/**
 * Ponto por WhatsApp (WhatsApp Business Cloud API da Meta).
 *
 * Fluxo: o colaborador manda "ponto" → o bot pede a localização atual →
 * o colaborador compartilha a localização → o ponto é registrado e o bot responde
 * com o comprovante. Ideal para equipes de campo, entregadores e obras, sem instalar app.
 *
 * Um único número de WhatsApp atende todas as empresas: o telefone cadastrado no RH
 * identifica colaborador e empresa (coleção global `whatsappIndex`).
 */
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions/v2';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PunchInput, Tenant } from '../../../../shared/types';
import { db, tenantRef } from '../core/app';
import { acceptPunches } from './punches';

const WA_TOKEN = defineSecret('WHATSAPP_TOKEN');
const WA_APP_SECRET = defineSecret('WHATSAPP_APP_SECRET');
const WA_VERIFY_TOKEN = defineSecret('WHATSAPP_VERIFY_TOKEN');
const WA_PHONE_NUMBER_ID = defineString('WHATSAPP_PHONE_NUMBER_ID', { default: '' });
const GRAPH_VERSION = defineString('WHATSAPP_GRAPH_VERSION', { default: 'v23.0' });

/** Localização enviada há mais de 5 min é recusada (evita reenviar localização antiga). */
const MAX_LOCATION_AGE_S = 5 * 60;
const KEYWORDS = /^(ponto|bater ponto|entrada|saida|saída|intervalo|volta|registrar)$/i;

interface WaMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
}

/** No Brasil, números antigos de WhatsApp podem vir sem o 9º dígito. Tenta as duas formas. */
export function candidatePhones(waId: string): string[] {
  const d = waId.replace(/\D/g, '');
  const out = new Set<string>([`+${d}`]);
  if (d.startsWith('55')) {
    const ddd = d.slice(2, 4);
    const rest = d.slice(4);
    if (rest.length === 8) out.add(`+55${ddd}9${rest}`);
    if (rest.length === 9 && rest.startsWith('9')) out.add(`+55${ddd}${rest.slice(1)}`);
  }
  return [...out];
}

function validSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const got = Buffer.from(header.slice(7), 'hex');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

async function reply(to: string, body: string): Promise<void> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION.value()}/${WA_PHONE_NUMBER_ID.value()}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN.value()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }),
  });
  if (!res.ok) logger.warn('Falha ao responder no WhatsApp', { status: res.status, body: await res.text() });
}

async function handleMessage(msg: WaMessage): Promise<void> {
  let link: { tenantId: string; employeeId: string } | null = null;
  for (const phone of candidatePhones(msg.from)) {
    const snap = await db.collection('whatsappIndex').doc(phone).get();
    if (snap.exists) {
      link = snap.data() as { tenantId: string; employeeId: string };
      break;
    }
  }
  if (!link) {
    await reply(msg.from, 'Olá! Este número não está cadastrado no ponto da sua empresa. Peça ao RH para cadastrar seu celular.');
    return;
  }
  const tSnap = await tenantRef(link.tenantId).get();
  const tenant = { id: tSnap.id, ...tSnap.data() } as Tenant;
  const appName = tenant.brand?.appName ?? 'JADS Ponto';
  if (!tSnap.exists || !['trial', 'active'].includes(tenant.status) || !tenant.settings?.features?.whatsapp) {
    await reply(msg.from, `O ponto por WhatsApp não está habilitado na sua empresa.`);
    return;
  }

  if (msg.type === 'text') {
    const text = (msg.text?.body ?? '').trim();
    if (KEYWORDS.test(text)) {
      await reply(msg.from, `📍 Para registrar o ponto no ${appName}, envie sua *localização atual*:\n📎 Anexar → Localização → *Enviar localização atual*.`);
    } else {
      await reply(msg.from, `Olá! Envie *ponto* para registrar sua marcação no ${appName}.`);
    }
    return;
  }

  if (msg.type !== 'location' || !msg.location) {
    await reply(msg.from, 'Não entendi. Envie *ponto* para registrar sua marcação.');
    return;
  }

  const sentAtS = Number(msg.timestamp);
  if (Date.now() / 1000 - sentAtS > MAX_LOCATION_AGE_S) {
    await reply(msg.from, '⏱️ Essa localização é antiga. Envie sua localização atual novamente.');
    return;
  }

  // Localização "escolhida" (lugar com nome/endereço) ≠ localização atual do aparelho.
  const pickedPlace = !!(msg.location.name || msg.location.address);
  const input: PunchInput = {
    id: `wa_${msg.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-60)}`,
    employeeId: link.employeeId,
    method: 'whatsapp',
    markedAtMs: sentAtS * 1000,
    clockVerified: true, // horário vem dos servidores da Meta
    queuedOffline: false,
    location: { lat: msg.location.latitude, lng: msg.location.longitude, accuracy: null, mocked: pickedPlace },
    device: { id: `whatsapp:${msg.from}`, model: 'WhatsApp', os: null, appVersion: null },
  };
  const [result] = await acceptPunches(
    tenant,
    { role: 'employee', employeeId: link.employeeId, deviceId: null, channel: 'whatsapp' },
    [input],
  ).catch(() => [{ id: input.id, status: 'rejected' as const, message: 'Erro ao registrar.' }]);

  if (result.status === 'rejected') {
    await reply(msg.from, `❌ Ponto não registrado: ${result.message ?? 'tente novamente.'}`);
    return;
  }
  const warn = result.flags?.includes('OUTSIDE_GEOFENCE')
    ? '\n⚠️ Você está fora do local de trabalho cadastrado. O RH será notificado.'
    : pickedPlace
      ? '\n⚠️ Você enviou um local escolhido, não sua localização atual. O RH será notificado.'
      : '';
  const [y, m, d] = (result.localDate ?? '').split('-');
  await reply(
    msg.from,
    `✅ *Ponto registrado* — ${appName}\n${tenant.name}\n🗓️ ${d}/${m}/${y} às ${result.localTime}\n🔖 Protocolo: ${input.id.slice(-10)}${warn}\n\nO comprovante oficial (com NSR) fica disponível no app.`,
  );
}

export const whatsappWebhook = onRequest(
  { secrets: [WA_TOKEN, WA_APP_SECRET, WA_VERIFY_TOKEN], maxInstances: 10 },
  async (req, res) => {
    if (req.method === 'GET') {
      // Verificação do webhook pela Meta
      if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === WA_VERIFY_TOKEN.value()) {
        res.status(200).send(String(req.query['hub.challenge'] ?? ''));
      } else res.sendStatus(403);
      return;
    }
    if (req.method !== 'POST') {
      res.sendStatus(405);
      return;
    }
    if (!validSignature(req.rawBody, req.get('x-hub-signature-256'), WA_APP_SECRET.value())) {
      res.sendStatus(401);
      return;
    }
    const messages: WaMessage[] = [];
    for (const entry of req.body?.entry ?? []) {
      for (const change of entry.changes ?? []) messages.push(...((change.value?.messages as WaMessage[]) ?? []));
    }
    for (const msg of messages) {
      try {
        await handleMessage(msg);
      } catch (err) {
        logger.error('Erro ao processar mensagem do WhatsApp', { err, id: msg.id });
      }
    }
    res.sendStatus(200);
  },
);
