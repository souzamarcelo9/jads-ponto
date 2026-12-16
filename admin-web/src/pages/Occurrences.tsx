import { useState } from 'react';
import { doc, orderBy, updateDoc, where } from 'firebase/firestore';
import { OCCURRENCE_LABEL, type Occurrence, type OccurrenceType } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { call, db, errMsg } from '../lib/firebase';
import { brDate, downloadBlob, toCsv, todayIso, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

type Row = Occurrence & { status: 'open' | 'justified' | 'resolved'; employeeName?: string; note?: string };

/** Relatório de Ocorrências: problemas identificados automaticamente antes do fechamento. */
export function Occurrences() {
  const p = useTenantPath();
  const { user } = useSession();
  const [status, setStatus] = useState<'open' | 'justified' | 'resolved'>('open');
  const [type, setType] = useState<OccurrenceType | ''>('');
  const occ = useCollection<Row>(p('occurrences'), [where('status', '==', status), orderBy('date', 'desc')], [status]);
  const [busy, setBusy] = useState(false);
  const rows = occ.data.filter((o) => !type || o.type === type);

  async function setRowStatus(o: Row & { id: string }, next: Row['status']) {
    const note = next === 'justified' ? prompt('Justificativa (ex.: atestado, serviço externo):') : null;
    if (next === 'justified' && !note) return;
    await updateDoc(doc(db, p('occurrences'), o.id), { status: next, note: note ?? o.note ?? null, resolvedBy: user?.uid ?? null, resolvedAtMs: Date.now() });
  }

  async function recompute() {
    const end = todayIso();
    const d = new Date();
    d.setDate(d.getDate() - 30);
    const start = d.toISOString().slice(0, 10);
    setBusy(true);
    try {
      const r = await call<unknown, { total: number }>('recomputeOccurrences', { start, end }, 300000);
      alert(`Recalculado: ${r.total} ocorrência(s) nos últimos 30 dias.`);
    } catch (err) {
      alert(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row">
        <div>
          <h2>Relatório de Ocorrências</h2>
          <p className="sub">Marcação ímpar, ponto faltante, batida durante férias, horas extras, intervalos e marcações suspeitas — calculado toda madrugada.</p>
        </div>
        <span className="spacer" />
        <button className="ghost" onClick={recompute} disabled={busy}>
          {busy ? 'Recalculando…' : 'Recalcular últimos 30 dias'}
        </button>
      </div>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <select value={status} onChange={(e) => setStatus(e.target.value as Row['status'])} style={{ maxWidth: 200 }}>
            <option value="open">Em aberto</option>
            <option value="justified">Justificadas</option>
            <option value="resolved">Resolvidas</option>
          </select>
          <select value={type} onChange={(e) => setType(e.target.value as OccurrenceType)} style={{ maxWidth: 260 }}>
            <option value="">Todos os tipos</option>
            {Object.entries(OCCURRENCE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <span className="spacer" />
          <button
            className="ghost"
            onClick={() =>
              downloadBlob(
                toCsv([['Data', 'Colaborador', 'Tipo', 'Detalhe', 'Situação'], ...rows.map((o) => [brDate(o.date), o.employeeName, OCCURRENCE_LABEL[o.type], o.message, o.status])]),
                'ocorrencias.csv',
                'text/csv',
              )
            }
          >
            Exportar CSV
          </button>
        </div>
        {occ.error ? <p className="error">{occ.error}</p> : null}
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Colaborador</th>
              <th>Ocorrência</th>
              <th>Detalhe</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td>{brDate(o.date)}</td>
                <td>{o.employeeName}</td>
                <td>
                  <Chip kind={o.severity === 'critical' ? 'bad' : o.severity === 'warning' ? 'warn' : 'info'}>{OCCURRENCE_LABEL[o.type]}</Chip>
                </td>
                <td>
                  {o.message}
                  {o.note ? <div className="muted">Justificativa: {o.note}</div> : null}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {status === 'open' ? (
                    <div className="row">
                      <button className="ghost small" onClick={() => setRowStatus(o, 'justified')}>
                        Justificar
                      </button>
                      <button className="small" onClick={() => setRowStatus(o, 'resolved')}>
                        Resolvida
                      </button>
                    </div>
                  ) : (
                    <button className="ghost small" onClick={() => setRowStatus(o, 'open')}>
                      Reabrir
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !occ.loading ? <p className="muted">Nenhuma ocorrência. 🎉</p> : null}
      </div>
    </>
  );
}
