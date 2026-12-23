export const onlyDigits = (s: string) => (s ?? '').replace(/\D/g, '');

/** Valida CPF pelos dígitos verificadores. */
export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

export function isValidCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export function formatCpf(value: string): string {
  const c = onlyDigits(value).padStart(11, '0');
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

/** Mascara o CPF para exibição (LGPD — minimização): ***.456.789-** */
export function maskCpf(value: string): string {
  const c = onlyDigits(value).padStart(11, '0');
  return `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**`;
}

/**
 * E-mail técnico usado no Firebase Auth para login do colaborador por CPF.
 * O colaborador nunca vê esse e-mail: ele digita código da empresa + CPF + senha.
 */
export function employeeLoginEmail(tenantSlug: string, cpf: string): string {
  return `${onlyDigits(cpf)}.${tenantSlug.toLowerCase()}@login.jadsponto.app`;
}

// Sem String.prototype.normalize: indisponível em alguns motores (ex.: Hermes no Android).
const ACCENTS: Record<string, string> = {
  'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
  'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i', 'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
  'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ç': 'c', 'ñ': 'n',
};

export function normalizeSlug(value: string | number): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, (ch) => ACCENTS[ch] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Telefone em E.164 para o Brasil (ex.: +5511999998888). */
export function toE164BR(phone: string): string | null {
  let d = onlyDigits(phone);
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  return `+55${d}`;
}
