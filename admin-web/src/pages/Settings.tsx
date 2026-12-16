import { useEffect, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { TenantBrand, TenantSettings } from '../../../shared/types';
import { db, errMsg, storage } from '../lib/firebase';
import { useSession } from '../lib/session';

const FEATURES: [keyof TenantSettings['features'], string, string][] = [
  ['gps', 'Ponto no app com GPS', 'Registro simples com horário e localização.'],
  ['qr', 'QR Code', 'QR do local (impresso ou no quiosque) e crachá QR.'],
  ['kiosk', 'Quiosque (ponto coletivo)', 'Todos registram em um só aparelho.'],
  ['face', 'Reconhecimento facial', 'No aparelho e offline. Dado sensível: exige aceite do colaborador.'],
  ['whatsapp', 'Ponto por WhatsApp', 'Para equipes de campo, sem instalar app. Exige configuração na Meta.'],
  ['leaves', 'Férias e folgas', 'Solicitação pelo app e aprovação pelo RH.'],
  ['payslips', 'Holerites', 'Envio de PDF com registro de visualização.'],
];

export function Settings() {
  const { tenant, claims } = useSession();
  const [brand, setBrand] = useState<TenantBrand | null>(null);
  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (tenant) {
      setBrand(tenant.brand);
      setSettings(tenant.settings);
    }
  }, [tenant]);
  if (!brand || !settings || !tenant) return null;

  async function save() {
    try {
      await updateDoc(doc(db, 'tenants', tenant!.id), { brand, settings, updatedAtMs: Date.now() });
      setSaved('Configurações salvas.');
      setTimeout(() => setSaved(null), 3000);
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function uploadLogo(file: File) {
    const r = ref(storage, `tenants/${claims.tenantId}/brand/logo-${Date.now()}`);
    await uploadBytes(r, file, { contentType: file.type });
    setBrand({ ...brand!, logoUrl: await getDownloadURL(r) });
  }

  return (
    <>
      <h2>Configurações</h2>
      <p className="sub">
        {tenant.legalName} · código de acesso <strong>{tenant.slug}</strong> · plano {tenant.plan} ({tenant.status})
      </p>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Marca (white-label)</h3>
        <div className="form">
          <label>
            Nome do app exibido
            <input value={brand.appName} maxLength={40} onChange={(e) => setBrand({ ...brand, appName: e.target.value })} />
          </label>
          <label>
            Cor principal
            <input type="color" value={brand.primaryColor} onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value })} />
          </label>
          <label>
            Cor secundária
            <input type="color" value={brand.secondaryColor} onChange={(e) => setBrand({ ...brand, secondaryColor: e.target.value })} />
          </label>
          <label>
            Logo (PNG/SVG, até 2 MB)
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
          </label>
        </div>
        {brand.logoUrl ? <img src={brand.logoUrl} alt="logo" style={{ maxHeight: 60, marginTop: 12 }} /> : null}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Formas de registro e módulos</h3>
        {FEATURES.map(([key, label, help]) => (
          <label className="inline" key={key} style={{ marginBottom: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={settings.features[key]} onChange={(e) => setSettings({ ...settings, features: { ...settings.features, [key]: e.target.checked } })} />
            <span>
              <strong>{label}</strong>
              <br />
              <span className="muted">{help}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Regras</h3>
        <div className="form">
          <label className="inline">
            <input type="checkbox" checked={settings.requireGeofence} onChange={(e) => setSettings({ ...settings, requireGeofence: e.target.checked })} />
            Bloquear ponto por GPS fora dos locais cadastrados
          </label>
          <label>
            Alerta de sincronização tardia (horas)
            <input type="number" min={1} max={720} value={settings.lateSyncHours} onChange={(e) => setSettings({ ...settings, lateSyncHours: Number(e.target.value) })} />
          </label>
          <label>
            Rigor do reconhecimento facial (0,60–0,90)
            <input type="number" step={0.01} min={0.6} max={0.9} value={settings.faceMatchThreshold} onChange={(e) => setSettings({ ...settings, faceMatchThreshold: Number(e.target.value) })} />
          </label>
          <label>
            Fuso horário
            <select value={settings.timezone} onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}>
              {['America/Sao_Paulo', 'America/Bahia', 'America/Fortaleza', 'America/Recife', 'America/Belem', 'America/Manaus', 'America/Cuiaba', 'America/Campo_Grande', 'America/Porto_Velho', 'America/Boa_Vista', 'America/Rio_Branco', 'America/Noronha'].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="row">
        {saved ? <span style={{ color: 'var(--ok)' }}>{saved}</span> : null}
        <span className="spacer" />
        <button onClick={save}>Salvar configurações</button>
      </div>
    </>
  );
}
