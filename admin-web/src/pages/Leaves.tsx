import { useState } from 'react';
import { addDoc, collection, deleteDoc, doc, orderBy, where } from 'firebase/firestore';
import type { Employee, Leave, LeaveType } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { db, errMsg } from '../lib/firebase';
import { brDate, todayIso, useCollection } from '../lib/hooks';
import { useTenantPath } from '../lib/session';

const LABEL: Record<LeaveType, string> = { ferias: 'Férias', folga: 'Folga', atestado: 'Atestado', afastamento: 'Afastamento', licenca: 'Licença' };

/** Visão de férias, folgas e afastamentos (aprovados e futuros). */
export function Leaves() {
  const p = useTenantPath();
  const employees = useCollection<Employee>(p('employees'), [where('active', '==', true)]);
  const leaves = useCollection<Leave & { employeeName?: string }>(p('leaves'), [where('status', '==', 'approved'), orderBy('startDate', 'desc')]);
  const [form, setForm] = useState({ employeeId: '', type: 'ferias' as LeaveType, startDate: '', endDate: '', notes: '' });
  const today = todayIso();
  const current = leaves.data.filter((l) => l.startDate <= today && l.endDate >= today);

  async function add() {
    const emp = employees.data.find((e) => e.id === form.employeeId);
    if (!emp || !form.startDate) return alert('Selecione colaborador e data de início.');
    try {
      await addDoc(collection(db, p('leaves')), {
        ...form,
        endDate: form.endDate || form.startDate,
        employeeName: emp.name,
        status: 'approved',
        createdAtMs: Date.now(),
      });
      setForm({ ...form, startDate: '', endDate: '', notes: '' });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  return (
    <>
      <h2>Férias e folgas</h2>
      <p className="sub">Períodos aprovados não geram falta. Marcações durante férias aparecem no Relatório de Ocorrências.</p>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Ausentes hoje ({current.length})</h3>
        {current.map((l) => (
          <Chip key={l.id} kind="info">
            {l.employeeName} — {LABEL[l.type]} até {brDate(l.endDate)}
          </Chip>
        ))}
        {!current.length ? <p className="muted">Ninguém ausente hoje.</p> : null}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Lançar período</h3>
        <div className="form">
          <label>
            Colaborador
            <select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
              <option value="">Selecione</option>
              {employees.data.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tipo
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as LeaveType })}>
              {Object.entries(LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Início
            <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </label>
          <label>
            Fim
            <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </label>
          <label>
            Observação
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <span className="spacer" />
          <button onClick={add}>Lançar</button>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Histórico aprovado</h3>
        <table>
          <tbody>
            {leaves.data.map((l) => (
              <tr key={l.id}>
                <td>{l.employeeName}</td>
                <td>{LABEL[l.type]}</td>
                <td>
                  {brDate(l.startDate)} a {brDate(l.endDate)}
                </td>
                <td>{l.notes}</td>
                <td>
                  <button className="ghost small" onClick={() => confirm('Excluir este período?') && deleteDoc(doc(db, p('leaves'), l.id))}>
                    Excluir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
