import { useState } from 'react';
import type { WorkLocation } from '../../../shared/types';
import { Chip, Modal } from '../components/Modal';
import { call, errMsg } from '../lib/firebase';
import { useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

interface Device {
  name: string;
  locationId: string;
  status: 'pending' | 'active' | 'revoked';
  activationExpiresAtMs?: number;
  lastBootstrapAtMs?: number;
  employeeCount?: number;
}

/** Quiosques (PontoREP): tablets fixos onde todos marcam por crachá QR ou rosto, mesmo offline. */
export function Kiosks() {
  const p = useTenantPath();
  const { tenant } = useSession();
  const devices = useCollection<Device>(p('devices'));
  const locations = useCollection<WorkLocation>(p('locations'));
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [code, setCode] = useState<string | null>(null);

  async function create() {
    try {
      const res = await call<unknown, { code: string }>('createKioskActivation', { name, locationId });
      setCode(res.code);
      setName('');
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function revoke(id: string) {
    if (!confirm('Desativar este quiosque? Ele deixará de aceitar marcações imediatamente.')) return;
    try {
      await call('revokeKiosk', { deviceId: id });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  return (
    <>
      <h2>Quiosques</h2>
      <p className="sub">Instale o app num tablet, toque em “Configurar este aparelho como quiosque” e informe o código da empresa e o código de ativação.</p>
      <div className="card">
        <div className="row">
          <input placeholder="Nome (ex.: Recepção)" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} />
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} style={{ maxWidth: 260 }}>
            <option value="">Local do quiosque</option>
            {locations.data.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button disabled={!name || !locationId} onClick={create}>
            Gerar código de ativação
          </button>
        </div>
        {!locations.data.length ? <p className="muted">Cadastre um local primeiro (menu Locais).</p> : null}
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Quiosque</th>
              <th>Local</th>
              <th>Situação</th>
              <th>Última atualização</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {devices.data.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td>
                <td>{locations.data.find((l) => l.id === d.locationId)?.name ?? '—'}</td>
                <td>
                  {d.status === 'active' ? (
                    <Chip kind="ok">ativo</Chip>
                  ) : d.status === 'pending' ? (
                    <Chip kind="warn">aguardando ativação</Chip>
                  ) : (
                    <Chip kind="bad">desativado</Chip>
                  )}
                </td>
                <td className="muted">
                  {d.lastBootstrapAtMs ? `${new Date(d.lastBootstrapAtMs).toLocaleString('pt-BR')} · ${d.employeeCount} colaboradores` : '—'}
                </td>
                <td>
                  {d.status !== 'revoked' ? (
                    <button className="danger small" onClick={() => revoke(d.id)}>
                      Desativar
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {code ? (
        <Modal title="Código de ativação" onClose={() => setCode(null)}>
          <p>No tablet, informe:</p>
          <p>
            Código da empresa: <strong style={{ fontSize: 22 }}>{tenant?.slug}</strong>
          </p>
          <p>
            Código de ativação: <strong style={{ fontSize: 32, letterSpacing: 3 }}>{code}</strong>
          </p>
          <p className="muted">Válido por 24 horas, uso único. Não será exibido novamente.</p>
        </Modal>
      ) : null}
    </>
  );
}
