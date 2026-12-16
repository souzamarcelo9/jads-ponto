import { useState } from 'react';
import { addDoc, collection, deleteDoc, doc, orderBy, where } from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import type { Employee } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { db, errMsg, storage } from '../lib/firebase';
import { thisMonth, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

interface Payslip {
  employeeId: string;
  employeeName: string;
  competence: string;
  storagePath: string;
  viewedAtMs?: number;
  uploadedAtMs: number;
}

/** Envio de holerites em PDF; o colaborador visualiza no app e a ciência fica registrada. */
export function Payslips() {
  const p = useTenantPath();
  const { claims } = useSession();
  const employees = useCollection<Employee>(p('employees'), [where('active', '==', true)]);
  const [competence, setCompetence] = useState(thisMonth());
  const slips = useCollection<Payslip>(p('payslips'), [where('competence', '==', competence), orderBy('employeeName')], [competence]);
  const [employeeId, setEmployeeId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload() {
    const emp = employees.data.find((e) => e.id === employeeId);
    if (!emp || !file) return;
    if (file.type !== 'application/pdf') return alert('Envie um arquivo PDF.');
    setBusy(true);
    try {
      const path = `tenants/${claims.tenantId}/payslips/${emp.id}/${competence}-${Date.now()}.pdf`;
      await uploadBytes(ref(storage, path), file, { contentType: 'application/pdf' });
      await addDoc(collection(db, p('payslips')), { employeeId: emp.id, employeeName: emp.name, competence, storagePath: path, uploadedAtMs: Date.now() });
      setFile(null);
      setEmployeeId('');
    } catch (err) {
      alert(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: Payslip & { id: string }) {
    if (!confirm(`Excluir holerite de ${s.employeeName}?`)) return;
    await deleteObject(ref(storage, s.storagePath)).catch(() => undefined);
    await deleteDoc(doc(db, p('payslips'), s.id));
  }

  const sent = new Set(slips.data.map((s) => s.employeeId));
  return (
    <>
      <h2>Holerites</h2>
      <p className="sub">Envie o PDF de cada colaborador. Ele recebe no app e a data de visualização fica registrada.</p>
      <div className="card">
        <div className="row">
          <input type="month" value={competence} onChange={(e) => setCompetence(e.target.value)} style={{ maxWidth: 180 }} />
          <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} style={{ maxWidth: 300 }}>
            <option value="">Colaborador</option>
            {employees.data
              .filter((e) => !sent.has(e.id))
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
          </select>
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ maxWidth: 280 }} />
          <button onClick={upload} disabled={!employeeId || !file || busy}>
            {busy ? 'Enviando…' : 'Enviar'}
          </button>
        </div>
      </div>
      <div className="card">
        <p className="muted">
          {sent.size} de {employees.data.length} enviados nesta competência.
        </p>
        <table>
          <tbody>
            {slips.data.map((s) => (
              <tr key={s.id}>
                <td>{s.employeeName}</td>
                <td>{s.viewedAtMs ? <Chip kind="ok">visualizado em {new Date(s.viewedAtMs).toLocaleDateString('pt-BR')}</Chip> : <Chip kind="warn">não visualizado</Chip>}</td>
                <td>
                  <button className="ghost small" onClick={() => remove(s)}>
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
