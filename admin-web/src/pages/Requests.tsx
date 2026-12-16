import { doc, orderBy, updateDoc, where } from 'firebase/firestore';
import type { AdjustmentRequest, Leave } from '../../../shared/types';
import { call, db, errMsg } from '../lib/firebase';
import { brDate, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

const LEAVE_LABEL: Record<string, string> = { ferias: 'Férias', folga: 'Folga', atestado: 'Atestado', afastamento: 'Afastamento', licenca: 'Licença' };

export function Requests() {
  const p = useTenantPath();
  const { user } = useSession();
  const adj = useCollection<AdjustmentRequest & { employeeName?: string; createdAtMs: number }>(p('adjustmentRequests'), [where('status', '==', 'pending'), orderBy('createdAtMs', 'desc')]);
  const leaves = useCollection<Leave & { employeeName?: string }>(p('leaves'), [where('status', '==', 'pending')]);

  async function review(id: string, approve: boolean) {
    const note = approve ? undefined : prompt('Motivo da recusa (opcional):') ?? undefined;
    try {
      await call('reviewAdjustment', { requestId: id, approve, note });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function reviewLeave(l: Leave, approve: boolean) {
    const { id, ...rest } = l;
    await updateDoc(doc(db, p('leaves'), id), { ...rest, status: approve ? 'approved' : 'rejected', reviewedBy: user?.uid ?? null, reviewedAtMs: Date.now() });
  }

  return (
    <>
      <h2>Solicitações</h2>
      <p className="sub">Ajustes de ponto e pedidos de férias/folga enviados pelo app.</p>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Ajustes de ponto ({adj.data.length})</h3>
        <table>
          <thead>
            <tr>
              <th>Colaborador</th>
              <th>Pedido</th>
              <th>Motivo</th>
              <th>Enviado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {adj.data.map((r) => (
              <tr key={r.id}>
                <td>{r.employeeName}</td>
                <td>{r.kind === 'include' ? `Incluir ${brDate(r.date)} às ${r.time}` : `Desconsiderar marcação de ${brDate(r.date)}`}</td>
                <td>{r.reason}</td>
                <td className="muted">{new Date(r.createdAtMs).toLocaleString('pt-BR')}</td>
                <td className="row">
                  <button className="small" onClick={() => review(r.id, true)}>
                    Aprovar
                  </button>
                  <button className="danger small" onClick={() => review(r.id, false)}>
                    Recusar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!adj.data.length ? <p className="muted">Nenhum ajuste pendente.</p> : null}
        <p className="muted">Ajustes aprovados não alteram a marcação original: entram no espelho como inclusão/desconsideração, com registro de quem aprovou.</p>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Férias e folgas ({leaves.data.length})</h3>
        <table>
          <tbody>
            {leaves.data.map((l) => (
              <tr key={l.id}>
                <td>{l.employeeName}</td>
                <td>{LEAVE_LABEL[l.type]}</td>
                <td>
                  {brDate(l.startDate)}
                  {l.endDate !== l.startDate ? ` a ${brDate(l.endDate)}` : ''}
                </td>
                <td>{l.notes}</td>
                <td className="row">
                  <button className="small" onClick={() => reviewLeave(l, true)}>
                    Aprovar
                  </button>
                  <button className="danger small" onClick={() => reviewLeave(l, false)}>
                    Recusar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!leaves.data.length ? <p className="muted">Nenhum pedido pendente.</p> : null}
      </div>
    </>
  );
}
