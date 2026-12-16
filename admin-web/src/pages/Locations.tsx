import { useState } from 'react';
import QRCode from 'qrcode';
import { addDoc, collection, doc, setDoc } from 'firebase/firestore';
import type { WorkLocation } from '../../../shared/types';
import { Chip, Modal } from '../components/Modal';
import { call, db, errMsg } from '../lib/firebase';
import { useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

/** Locais de trabalho: cerca virtual (raio) e QR Code fixo para impressão. */
export function Locations() {
  const p = useTenantPath();
  const { tenant } = useSession();
  const locations = useCollection<WorkLocation>(p('locations'));
  const [edit, setEdit] = useState<Partial<WorkLocation> | null>(null);
  const [qr, setQr] = useState<{ name: string; dataUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!edit) return;
    const lat = Number(edit.lat);
    const lng = Number(edit.lng);
    if (!edit.name || !Number.isFinite(lat) || !Number.isFinite(lng)) return setError('Informe nome, latitude e longitude.');
    const data = { name: edit.name, address: edit.address ?? '', lat, lng, radiusM: Number(edit.radiusM ?? 150), active: edit.active ?? true };
    try {
      if (edit.id) await setDoc(doc(db, p('locations'), edit.id), data);
      else await addDoc(collection(db, p('locations')), data);
      setEdit(null);
    } catch (err) {
      setError(errMsg(err));
    }
  }

  function useMyPosition() {
    navigator.geolocation.getCurrentPosition(
      (pos) => setEdit((e) => ({ ...e, lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) })),
      () => setError('Não foi possível obter a localização do navegador.'),
      { enableHighAccuracy: true },
    );
  }

  async function printQr(l: WorkLocation, rotate = false) {
    if (rotate && !confirm('Gerar novo QR invalida o QR impresso atual deste local. Continuar?')) return;
    try {
      const res = await call<unknown, { qr: string; name: string }>('getLocationQr', { locationId: l.id, rotate });
      setQr({ name: res.name, dataUrl: await QRCode.toDataURL(res.qr, { width: 600, margin: 2 }) });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  return (
    <>
      <div className="row">
        <div>
          <h2>Locais e QR Codes</h2>
          <p className="sub">Defina onde o ponto pode ser registrado. Use o QR impresso na parede ou o QR dinâmico do quiosque.</p>
        </div>
        <span className="spacer" />
        <button onClick={() => setEdit({ radiusM: 150, active: true })}>+ Novo local</button>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Local</th>
              <th>Coordenadas</th>
              <th>Raio</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {locations.data.map((l) => (
              <tr key={l.id}>
                <td>
                  <strong>{l.name}</strong> {l.active === false ? <Chip kind="bad">inativo</Chip> : null}
                  <div className="muted">{l.address}</div>
                </td>
                <td>
                  <a href={`https://www.google.com/maps?q=${l.lat},${l.lng}`} target="_blank" rel="noreferrer">
                    {l.lat.toFixed(5)}, {l.lng.toFixed(5)}
                  </a>
                </td>
                <td>{l.radiusM} m</td>
                <td className="row">
                  <button className="ghost small" onClick={() => setEdit(l)}>
                    Editar
                  </button>
                  {tenant?.settings.features.qr ? (
                    <>
                      <button className="ghost small" onClick={() => printQr(l)}>
                        QR para imprimir
                      </button>
                      <button className="ghost small" onClick={() => printQr(l, true)}>
                        Gerar novo QR
                      </button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!locations.data.length ? <p className="muted">Sem locais cadastrados, o ponto por GPS é aceito em qualquer lugar (sem cerca virtual).</p> : null}
      </div>

      {edit ? (
        <Modal title={edit.id ? 'Editar local' : 'Novo local'} onClose={() => setEdit(null)}>
          <div className="form">
            <label>
              Nome
              <input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </label>
            <label>
              Endereço
              <input value={edit.address ?? ''} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
            </label>
            <label>
              Latitude
              <input value={edit.lat ?? ''} onChange={(e) => setEdit({ ...edit, lat: e.target.value as unknown as number })} placeholder="-23.550520" />
            </label>
            <label>
              Longitude
              <input value={edit.lng ?? ''} onChange={(e) => setEdit({ ...edit, lng: e.target.value as unknown as number })} placeholder="-46.633308" />
            </label>
            <label>
              Raio da cerca (metros)
              <input type="number" min={20} max={5000} value={edit.radiusM ?? 150} onChange={(e) => setEdit({ ...edit, radiusM: Number(e.target.value) })} />
            </label>
            <label className="inline">
              <input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Ativo
            </label>
          </div>
          <p className="muted">
            Dica: abra o local no Google Maps, clique com o botão direito no ponto e copie as coordenadas — ou{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), useMyPosition())}>
              use a posição deste computador
            </a>
            .
          </p>
          {error ? <p className="error">{error}</p> : null}
          <div className="row">
            <span className="spacer" />
            <button onClick={save}>Salvar</button>
          </div>
        </Modal>
      ) : null}

      {qr ? (
        <Modal title="QR Code do local" onClose={() => setQr(null)}>
          <div style={{ textAlign: 'center' }}>
            <h2>{tenant?.brand.appName}</h2>
            <img src={qr.dataUrl} alt="QR Code" style={{ width: 360 }} />
            <h3>{qr.name}</h3>
            <p>Abra o app e toque em “Ler QR Code do local” para registrar o ponto.</p>
          </div>
          <div className="row no-print">
            <span className="spacer" />
            <button onClick={() => window.print()}>Imprimir</button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
