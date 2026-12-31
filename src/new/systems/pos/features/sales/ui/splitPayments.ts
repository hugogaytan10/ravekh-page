export const splitPaymentLabels = {
  EFECTIVO: "Efectivo",
  "TARJETA DE DEBITO": "Tarjeta de débito",
  "TARJETA DE CREDITO": "Tarjeta de crédito",
  TRANSFERENCIA: "Transferencia",
  MONEDERO: "Monedero",
  "LINK DE PAGO": "Link de pago",
  OTROS: "Otros",
} as const;

type SplitMethod = keyof typeof splitPaymentLabels;
export const splitPaymentOptions = Object.keys(splitPaymentLabels) as SplitMethod[];
export type SplitAmounts = Partial<Record<SplitMethod, string>>;
export type SplitPayment = {Method: SplitMethod; Amount: number};

export function parseSplitPayments(inputs: SplitAmounts) {
  const payments: SplitPayment[] = [];
  let cents = 0;
  for (const Method of splitPaymentOptions) {
    const input = inputs[Method]?.trim().replace(",", ".") ?? "";
    if (!input) continue;
    if (!/^\d+(?:\.\d{1,2})?$/.test(input)) return null;
    const amount = Math.round(Number(input) * 100);
    if (!Number.isSafeInteger(amount) || amount > 9_999_999_999) return null;
    if (amount === 0) continue;
    cents += amount;
    payments.push({Method, Amount: amount / 100});
  }
  return {payments, cents};
}

export function formatSplitPayments(payments: SplitPayment[], money: (amount: number) => string) {
  return payments.map(({Method, Amount}) => `${splitPaymentLabels[Method]} ${money(Amount)}`).join(" + ");
}
