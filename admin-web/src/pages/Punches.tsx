import { useState } from 'react';
import { orderBy, where } from 'firebase/firestore';
import { FLAG_LABEL, METHOD_LABEL, type PunchRecord, type WorkLocation } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { brDate, downloadBlob, toCsv, todayIso, useCollection } from '../lib/hooks';
import { useTenantPath } from '../lib/session';

/** Todas as marcações de um dia (originais e imutáveis). */
export function Punches() {
  const p = useTenantPath();
  const [date, setDate] = useState(todayIso());
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const punches = useCollection<PunchRecord>(p('punches'), [where('localDate', '==', date), orderBy('markedAtMs', 'desc')], [date]);
  const locations = useCollection<WorkLocation>(p('locations'));
  const rows = punches.data.filter((x) => !onlyFlagged || x.flags?.length);
  const locName = (id: string | null) => locations.data.find((l) => l.id === id)?.name ?? '—';

  function exportCsv() {
    downloadBlob(
      toCsv([
        ['Data', 'Hora', 'Colaborador', 'CPF', 'Forma', 'Local', 'Distância (m)', 'Online', 'NSR', 'Alertas'],
        ...rows.map((x) => [brDate(x.localDate), x.localTime, x.employeeName, x.cpf, METHOD_LABEL[x.method], locName(x.locationId), x.distanceM, x.online ? 'sim' : 'não', x.nsr, x.flags.map((f) => FLAG_LABEL[f]).join(', ')]),
      ]),
      `marcacoes-${date}.csv`,
      'text/csv',
    );
  }

  return (
    <>
      <h2>Marcações</h2>
      <p className="sub">Registros originais — nunca são alterados. Correções são feitas por ajustes aprovados.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 180 }} />
          <label className="inline">
            <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Só com alerta
          </label>
          <span className="spacer" />
          <button className="ghost" onClick={exportCsv}>
            Exportar CSV
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Colaborador</th>
              <th>Forma</th>
              <th>Local</th>
              <th>NSR</th>
              <th>Alertas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td>
                  <strong>{x.localTime}</strong>
                  <div className="muted">{x.online ? 'online' : `offline · enviado ${new Date(x.recordedAtMs).toLocaleString('pt-BR')}`}</div>
                </td>
                <td>{x.employeeName}</td>
                <td>
                  {METHOD_LABEL[x.method]}
                  {x.face ? <div className="muted">similaridade {Math.round(x.face.score * 100)}%</div> : null}
                </td>
                <td>
                  {locName(x.locationId)}
                  {x.location ? (
                    <div>
                      <a href={`https://www.google.com/maps?q=${x.location.lat},${x.location.lng}`} target="_blank" rel="noreferrer" className="muted">
                        ver no mapa{x.distanceM !== null ? ` · ${x.distanceM} m` : ''}
                      </a>
                    </div>
                  ) : null}
                </td>
                <td>{x.nsr ?? <span className="muted">…</span>}</td>
                <td>
                  {x.flags.map((f) => (
                    <Chip key={f} kind={f === 'MOCK_LOCATION' || f === 'QR_TIME_MISMATCH' ? 'bad' : 'warn'}>
                      {FLAG_LABEL[f]}
                    </Chip>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <p className="muted">Nenhuma marcação nesta data.</p> : null}
      </div>
    </>
  );
}
