import { Link } from 'react-router-dom';
import { orderBy, where } from 'firebase/firestore';
import { FLAG_LABEL, METHOD_LABEL, type Employee, type PunchRecord } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { todayIso, useCollection } from '../lib/hooks';
import { useTenantPath } from '../lib/session';

export function Dashboard() {
  const p = useTenantPath();
  const today = todayIso();
  const punches = useCollection<PunchRecord>(p('punches'), [where('localDate', '==', today), orderBy('markedAtMs', 'desc')], [today]);
  const employees = useCollection<Employee>(p('employees'), [where('active', '==', true)]);
  const occ = useCollection<{ type: string }>(p('occurrences'), [where('status', '==', 'open')]);
  const adj = useCollection(p('adjustmentRequests'), [where('status', '==', 'pending')]);
  const leaves = useCollection(p('leaves'), [where('status', '==', 'pending')]);

  const byEmp = new Map<string, number>();
  for (const x of punches.data) byEmp.set(x.employeeId, (byEmp.get(x.employeeId) ?? 0) + 1);
  const present = [...byEmp.values()].filter((n) => n % 2 === 1).length;
  const flagged = punches.data.filter((x) => x.flags?.length);

  return (
    <>
      <h2>Visão geral</h2>
      <p className="sub">Hoje, {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}</p>
      <div className="grid">
        <div className="card kpi">
          {present}
          <small>em jornada agora (marcações ímpares)</small>
        </div>
        <div className="card kpi">
          {byEmp.size}/{employees.data.length}
          <small>colaboradores marcaram hoje</small>
        </div>
        <Link to="/ocorrencias" className="card kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
          {occ.data.length}
          <small>ocorrências em aberto</small>
        </Link>
        <Link to="/solicitacoes" className="card kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
          {adj.data.length + leaves.data.length}
          <small>solicitações aguardando análise</small>
        </Link>
      </div>

      {flagged.length ? (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>⚠ Marcações com alerta hoje</h3>
          <table>
            <tbody>
              {flagged.map((x) => (
                <tr key={x.id}>
                  <td>{x.localTime}</td>
                  <td>{x.employeeName}</td>
                  <td>
                    {x.flags.map((f) => (
                      <Chip key={f} kind="warn">
                        {FLAG_LABEL[f]}
                      </Chip>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Últimas marcações</h3>
        {punches.error ? <p className="error">{punches.error}</p> : null}
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Colaborador</th>
              <th>Forma</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {punches.data.slice(0, 30).map((x) => (
              <tr key={x.id}>
                <td>{x.localTime}</td>
                <td>{x.employeeName}</td>
                <td>{METHOD_LABEL[x.method]}</td>
                <td>{x.online ? <Chip kind="ok">online</Chip> : <Chip kind="info">offline</Chip>}</td>
              </tr>
            ))}
            {!punches.data.length ? (
              <tr>
                <td colSpan={4} className="muted">
                  Nenhuma marcação hoje.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
