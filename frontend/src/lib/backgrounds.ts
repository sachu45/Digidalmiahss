import { useSyncExternalStore } from "react";

/*
 * Background packs for the examination screens. Each pack is one artwork
 * (public/backgrounds/<id>.webp, rendered from scripts/backgrounds/art.mjs)
 * drawn on the colours of its subject. A student picks one pack per subject
 * and the choice is remembered on this device.
 */

export type BackgroundCategory = "ACC" | "COM";

export interface BackgroundPack {
  id: string;
  category: BackgroundCategory;
  name: string;
  /** Short description shown in the picker. */
  hint: string;
}

export const CATEGORY_NAME: Record<BackgroundCategory, string> = { ACC: "Accountancy", COM: "Commerce" };

export const BACKGROUNDS: BackgroundPack[] = [
  // Accountancy
  { id: "journal", category: "ACC", name: "Journal Entries", hint: "Journal page, Dr and Cr columns" },
  { id: "ledger", category: "ACC", name: "Ledger Accounts", hint: "Ruled ledger, T-accounts" },
  { id: "trial-balance", category: "ACC", name: "Trial Balance", hint: "Debit and credit worksheet" },
  { id: "balance-sheet", category: "ACC", name: "Balance Sheet", hint: "Liabilities, capital and assets" },
  { id: "profit-loss", category: "ACC", name: "Profit & Loss", hint: "Revenue, expenses, net profit" },
  { id: "cash-book", category: "ACC", name: "Cash Book", hint: "Cash and bank columns, notes" },
  { id: "bank-reconciliation", category: "ACC", name: "Bank Reconciliation", hint: "Passbook, cheque, statement" },
  { id: "depreciation", category: "ACC", name: "Depreciation", hint: "Asset register and decline curve" },
  { id: "final-accounts", category: "ACC", name: "Final Accounts", hint: "Trading, P&L and balance sheet" },
  { id: "cost-accounting", category: "ACC", name: "Cost Accounting", hint: "Cost sheet with gears" },
  { id: "gst-tax", category: "ACC", name: "GST & Taxation", hint: "Tax invoice, CGST, SGST, IGST" },
  { id: "auditing", category: "ACC", name: "Auditing", hint: "Checklist, stamp, magnifier" },
  { id: "financial-accounting", category: "ACC", name: "Financial Accounting", hint: "Calculator and spreadsheet" },
  { id: "partnership", category: "ACC", name: "Partnership Accounts", hint: "Deed and 3 : 2 : 1 sharing" },
  { id: "company-accounts", category: "ACC", name: "Company Accounts", hint: "Share certificate, dividends" },
  { id: "business-math", category: "ACC", name: "Business Mathematics", hint: "Formulas and growth graph" },
  { id: "accounting-office", category: "ACC", name: "Accounting Office", hint: "Desk, calculator, papers" },
  // Commerce
  { id: "principles-commerce", category: "COM", name: "Principles of Commerce", hint: "Exchange cycle, coins, tags" },
  { id: "international-trade", category: "COM", name: "International Trade", hint: "Containers, ship, bill of exchange" },
  { id: "banking", category: "COM", name: "Banking", hint: "Cheques, passbook, coins" },
  { id: "marketing", category: "COM", name: "Marketing", hint: "Megaphone, target, campaign" },
  { id: "business-organisation", category: "COM", name: "Business Organisation", hint: "Ownership forms chart" },
  { id: "entrepreneurship", category: "COM", name: "Entrepreneurship", hint: "Stairs, idea and plan" },
  { id: "consumer-protection", category: "COM", name: "Consumer Protection", hint: "Labels, seal, bill" },
  { id: "insurance", category: "COM", name: "Insurance", hint: "Policy, shield, premium receipt" },
  { id: "stock-exchange", category: "COM", name: "Stock Exchange", hint: "Candlesticks, share, ticker" },
  { id: "e-commerce", category: "COM", name: "E-Commerce", hint: "Cart, card, digital receipt" },
  { id: "business-economics", category: "COM", name: "Business Economics", hint: "Demand and supply curves" },
  { id: "logistics-warehousing", category: "COM", name: "Logistics & Warehousing", hint: "Shelves, truck, stock register" },
  { id: "business-law", category: "COM", name: "Business Law", hint: "Scales, contract, seal" },
  { id: "trade-documentation", category: "COM", name: "Trade Documentation", hint: "PO, invoice, challan, bill" },
  { id: "human-resource", category: "COM", name: "Human Resource Mgmt", hint: "ID cards, payroll, attendance" },
  { id: "business-management", category: "COM", name: "Business Management", hint: "Pyramid, planning chart" },
  { id: "retail-business", category: "COM", name: "Retail Business", hint: "Shelves, billing counter" },
  { id: "business-communication", category: "COM", name: "Business Communication", hint: "Memo, meeting table, board" },
];

/** Packs keep the look of the first version of each subject. */
export const DEFAULT_BACKGROUND: Record<BackgroundCategory, string> = { ACC: "ledger", COM: "international-trade" };

const KEY = "exam-backgrounds";

export const backgroundsIn = (category: BackgroundCategory) => BACKGROUNDS.filter((b) => b.category === category);
export const findBackground = (id: string) => BACKGROUNDS.find((b) => b.id === id);
export const backgroundUrl = (id: string) => `/backgrounds/${id}.webp`;

type Choices = Partial<Record<BackgroundCategory, string>>;

/** Read on every call, so a choice saved in another tab or test is seen. */
function readChoices(): Choices {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Choices = {};
    for (const category of ["ACC", "COM"] as const) {
      const id = raw[category];
      if (typeof id === "string" && findBackground(id)?.category === category) out[category] = id;
    }
    return out;
  } catch {
    return {};
  }
}

export function getBackground(category: BackgroundCategory): string {
  return readChoices()[category] ?? DEFAULT_BACKGROUND[category];
}

const listeners = new Set<() => void>();

/** Saves the choice on this device and updates every open screen at once. */
export function chooseBackground(category: BackgroundCategory, id: string) {
  if (findBackground(id)?.category !== category) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readChoices(), [category]: id }));
  } catch {
    // storage blocked (private mode): the choice still applies for this visit
    memory[category] = id;
  }
  listeners.forEach((l) => l());
}

const memory: Choices = {};
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Current background pack id for a subject; re-renders when the student changes it. */
export function useBackground(category: BackgroundCategory): string {
  return useSyncExternalStore(
    subscribe,
    () => readChoices()[category] ?? memory[category] ?? DEFAULT_BACKGROUND[category],
    () => DEFAULT_BACKGROUND[category]
  );
}
