import { useState } from 'react';
import { addDoc, collection, deleteDoc, doc, orderBy, setDoc } from 'firebase/firestore';
import { intervalMinutes } from '../../../shared/timesheet';
import { fromMinutes } from '../../../shared/time';
import type { Schedule, TimeInterval } from '../../../shared/types';
import { Modal } from '../components/Modal';
import { db, errMsg } from '../lib/firebase';
import { brDate, todayIso, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const commercial: TimeInterval[] = [
  { start: '08:00', end: '12:00' },
  { start: '13:00', end: '17:48' },
];

/** Modelos prontos para acelerar o cadastro. */
const TEMPLATES: Record<string, Omit<Schedule, 'id'>> = {
  comercial: { name: 'Comercial 44h (seg–sex)', kind: 'weekly', toleranceMinutes: 10, weekly: { '0': [], '1': commercial, '2': commercial, '3': commercial, '4': commercial, '5': commercial, '6': [] } },
  seisPorUm: {
    name: '6x1 — 7h20',
    kind: 'weekly',
    toleranceMinutes: 10,
    weekly: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), d === 0 ? [] : [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '16:20' }]])),
  },
  dozeDia: { name: '12x36 diurno', kind: 'cycle', toleranceMinutes: 10, cycle: { startDate: todayIso(), pattern: [[{ start: '07:00', end: '19:00' }], []] } },
  dozeNoite: { name: '12x36 noturno', kind: 'cycle', toleranceMinutes: 10, cycle: { startDate: todayIso(), pattern: [[{ start: '19:00', end: '07:00' }], []] } },
};

function intervalsToText(list: TimeInterval[]) {
  return list.map((i) => `${i.start}-${i.end}`).join(', ');
}
function textToIntervals(text: string): TimeInterval[] | null {
  if (!text.trim()) return [];
  const parts = text.split(',').map((s) => s.trim());
  const out: TimeInterval[] = [];
  for (const part of parts) {
    const m = part.match(/^([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/);
    if (!m) return null;
    out.push({ start: `${m[1]}:${m[2]}`, end: `${m[3]}:${m[4]}` });
  }
  return out;
}

export function Schedules() {
  const p = useTenantPath();
  const { isAdmin } = useSession();
  const schedules = useCollection<Schedule>(p('schedules'));
  const holidays = useCollection<{ date: string; name: string }>(p('holidays'), [orderBy('date')]);
  const [edit, setEdit] = useState<(Omit<Schedule, 'id'> & { id?: string }) | null>(null);
  const [texts, setTexts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hDate, setHDate] = useState('');
  const [hName, setHName] = useState('');

  function open(s: Omit<Schedule, 'id'> & { id?: string }) {
    setEdit(s);
    setError(null);
    setTexts(s.kind === 'weekly' ? DAYS.map((_, i) => intervalsToText(s.weekly?.[String(i)] ?? [])) : (s.cycle?.pattern ?? []).map(intervalsToText));
  }

  async function save() {
    if (!edit) return;
    const parsed = texts.map(textToIntervals);
    if (parsed.some((x) => x === null)) return setError('Use o formato 08:00-12:00, 13:00-17:00 (vazio = folga).');
    const data: Omit<Schedule, 'id'> =
      edit.kind === 'weekly'
        ? { name: edit.name, kind: 'weekly', toleranceMinutes: edit.toleranceMinutes, weekly: Object.fromEntries(parsed.map((v, i) => [String(i), v!])) }
        : { name: edit.name, kind: 'cycle', toleranceMinutes: edit.toleranceMinutes, cycle: { startDate: edit.cycle?.startDate ?? todayIso(), pattern: parsed as TimeInterval[][] } };
    try {
      if (edit.id) await setDoc(doc(db, p('schedules'), edit.id), data);
      else await addDoc(collection(db, p('schedules')), data);
      setEdit(null);
    } catch (err) {
      setError(errMsg(err));
    }
  }

  const weeklyHours = (s: Schedule) =>
    s.kind === 'weekly'
      ? fromMinutes(Object.values(s.weekly ?? {}).flat().reduce((a, iv) => a + intervalMinutes(iv), 0)) + ' /semana'
      : `ciclo de ${s.cycle?.pattern.length} dias`;

  return (
    <>
      <div className="row">
        <div>
          <h2>Escalas e feriados</h2>
          <p className="sub">Jornadas semanais (comercial, 6x1) ou cíclicas (12x36, turnos). Usadas no espelho e no Relatório de Ocorrências.</p>
        </div>
        <span className="spacer" />
        {isAdmin ? (
          <select onChange={(e) => e.target.value && open({ ...TEMPLATES[e.target.value] })} value="" style={{ maxWidth: 240 }}>
            <option value="">+ Nova escala a partir de…</option>
            <option value="comercial">Comercial 44h</option>
            <option value="seisPorUm">6x1</option>
            <option value="dozeDia">12x36 diurno</option>
            <option value="dozeNoite">12x36 noturno</option>
          </select>
        ) : null}
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Escala</th>
              <th>Tipo</th>
              <th>Carga</th>
              <th>Tolerância</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schedules.data.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.kind === 'weekly' ? 'Semanal' : `Cíclica desde ${brDate(s.cycle?.startDate ?? '')}`}</td>
                <td>{weeklyHours(s)}</td>
                <td>{s.toleranceMinutes} min/dia</td>
                <td className="row">
                  {isAdmin ? (
                    <>
                      <button className="ghost small" onClick={() => open(s)}>
                        Editar
                      </button>
                      <button className="danger small" onClick={() => confirm(`Excluir a escala "${s.name}"?`) && deleteDoc(doc(db, p('schedules'), s.id))}>
                        Excluir
                      </button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!schedules.data.length ? <p className="muted">Nenhuma escala. Crie a partir de um modelo acima.</p> : null}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Feriados</h3>
        {isAdmin ? (
          <div className="row" style={{ marginBottom: 12 }}>
            <input type="date" value={hDate} onChange={(e) => setHDate(e.target.value)} style={{ maxWidth: 180 }} />
            <input placeholder="Nome do feriado" value={hName} onChange={(e) => setHName(e.target.value)} style={{ maxWidth: 280 }} />
            <button
              disabled={!hDate || !hName}
              onClick={async () => {
                await setDoc(doc(db, p('holidays'), hDate), { date: hDate, name: hName });
                setHDate('');
                setHName('');
              }}
            >
              Adicionar
            </button>
          </div>
        ) : null}
        <table>
          <tbody>
            {holidays.data.map((h) => (
              <tr key={h.id}>
                <td>{brDate(h.date)}</td>
                <td>{h.name}</td>
                <td>{isAdmin ? <button className="ghost small" onClick={() => deleteDoc(doc(db, p('holidays'), h.id))}>Remover</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit ? (
        <Modal title={edit.id ? 'Editar escala' : 'Nova escala'} onClose={() => setEdit(null)}>
          <div className="form">
            <label>
              Nome
              <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </label>
            <label>
              Tolerância diária (min)
              <input type="number" min={0} max={30} value={edit.toleranceMinutes} onChange={(e) => setEdit({ ...edit, toleranceMinutes: Number(e.target.value) })} />
            </label>
            {edit.kind === 'cycle' ? (
              <label>
                Início do ciclo (1º dia de trabalho)
                <input type="date" value={edit.cycle?.startDate ?? ''} onChange={(e) => setEdit({ ...edit, cycle: { ...edit.cycle!, startDate: e.target.value } })} />
              </label>
            ) : null}
          </div>
          <p className="muted">Horários no formato 08:00-12:00, 13:00-17:00. Deixe vazio para folga. Turno que passa da meia-noite: 22:00-06:00.</p>
          {texts.map((t, i) => (
            <label key={i} style={{ marginBottom: 8 }}>
              {edit.kind === 'weekly' ? DAYS[i] : `Dia ${i + 1} do ciclo`}
              <input value={t} onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          {edit.kind === 'cycle' ? (
            <div className="row">
              <button className="ghost small" onClick={() => setTexts([...texts, ''])}>
                + dia no ciclo
              </button>
              {texts.length > 1 ? (
                <button className="ghost small" onClick={() => setTexts(texts.slice(0, -1))}>
                  − dia
                </button>
              ) : null}
            </div>
          ) : null}
          {error ? <p className="error">{error}</p> : null}
          <div className="row" style={{ marginTop: 12 }}>
            <span className="spacer" />
            <button onClick={save}>Salvar</button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
