import { Account, PromiseReminder, BusinessCard, MarketInvoice, PurchaseInvoice, CollectionReceipt, PaymentVoucher, ExpenseRecord, JournalEntry } from '../types';

// Clean structural Chart of Accounts heads with 0 opening balances (no demo figures)
export const INITIAL_ACCOUNTS: Account[] = [
  { id: '10001', name: 'نقدی کھاتہ', englishName: 'Cash Account', type: 'Asset', subType: 'Cash', openingBalance: 0, balanceType: 'Dr' },
  { id: '10002', name: 'بینک کھاتہ', englishName: 'Bank Account', type: 'Asset', subType: 'Bank', openingBalance: 0, balanceType: 'Dr' },
  { id: '20001', name: 'فرضی فروخت کھاتہ', englishName: 'Suspense Sales', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '30001', name: 'ماہانہ کرایہ دکان و دفتر', englishName: 'Monthly Rent Shop', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30002', name: 'بل بجلی و ٹیلی فون وغیرہ', englishName: 'Electricity & Utility Bills', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30003', name: 'اخراجات برائے دوکان', englishName: 'Shop Expenses', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30004', name: 'اخراجات برائے گھر', englishName: 'Domestic Expenses', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30005', name: 'مارکیٹ فیس', englishName: 'Market Fee Expense', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30101', name: 'نوٹ وغیرہ', englishName: 'General Notes Record', type: 'Equity', subType: 'Other', openingBalance: 0, balanceType: 'Cr' },
  { id: '30661', name: 'مال بل کرایہ گاڑی', englishName: 'Vehicle Freight Carriage', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30662', name: 'مال بل مزدوری', englishName: 'Labor charges', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30663', name: 'مال بل ڈاک ٹیلیفون', englishName: 'Postage & Trunk Calls', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30664', name: 'مال بل دیگر چارجز', englishName: 'Other Carriage Charges', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '80601', name: 'ابتدائی رقوم', englishName: 'Opening Balances Equity', type: 'Equity', subType: 'Capital', openingBalance: 0, balanceType: 'Cr' },
  { id: '80602', name: 'تنخواہ کھاتہ', englishName: 'Salary Expense Account', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '80651', name: 'اگراہی نقد', englishName: 'Cash Receivable Control', type: 'Asset', subType: 'Receivable', openingBalance: 0, balanceType: 'Dr' },
  { id: '80652', name: 'اگراہی ادھار', englishName: 'Credit Receivable Control', type: 'Asset', subType: 'Receivable', openingBalance: 0, balanceType: 'Dr' },
  { id: '80653', name: 'اگراہی کمیشن نقد', englishName: 'Commission Direct', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80654', name: 'اگراہی کمیشن ادھار', englishName: 'Commission Outstanding', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80655', name: 'اگراہی مارکیٹ فیس', englishName: 'Market Fee Collector Account', type: 'Liability', subType: 'Payable', openingBalance: 0, balanceType: 'Cr' },
  { id: '80661', name: 'مال بل نقد', englishName: 'Cash Purchase Control', type: 'Expense', subType: 'Purchase', openingBalance: 0, balanceType: 'Dr' },
  { id: '80662', name: 'مال بل', englishName: 'Trade Purchase Account', type: 'Expense', subType: 'Purchase', openingBalance: 0, balanceType: 'Dr' },
  { id: '80663', name: 'مال بل کمیشن', englishName: 'Produce Commission Revenue', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80664', name: 'مال بل مارکیٹ فیس', englishName: 'Market Commission Tax', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80665', name: 'مال بل فرق', englishName: 'Shortage/Excess Diff Account', type: 'Expense', subType: 'Other', openingBalance: 0, balanceType: 'Dr' },
  { id: '80666', name: 'مال بل کمیشن واپسی', englishName: 'Returned Commission', type: 'Expense', subType: 'Other', openingBalance: 0, balanceType: 'Dr' }
];

export const INITIAL_CUSTOMERS: Account[] = [];

export const INITIAL_SUPPLIERS: Account[] = [];

export const INITIAL_PRODUCTS = [
  { id: 'P01', name: 'آلو سرخ امپورٹڈ', nameEng: 'Red Potato', category: 'Vegetable' },
  { id: 'P02', name: 'پیاز دیسی درجہ اول', nameEng: 'Local Onion A-Grade', category: 'Vegetable' },
  { id: 'P03', name: 'لہسن چائنا کوالٹی', nameEng: 'Garlic China', category: 'Vegetable' },
  { id: 'P04', name: 'ٹماٹر ہائبرڈ سندر', nameEng: 'Tomato Hybrid', category: 'Vegetable' },
  { id: 'P05', name: 'پیسٹیسائڈ ایمامیکٹن', nameEng: 'Emamectin Benzoate 5%', category: 'Pesticide' },
  { id: 'P06', name: 'یوریا زرخیز سونا کھاد', nameEng: 'Sona Urea Fertilizer', category: 'Fertilizer' },
  { id: 'P07', name: 'ڈی اے پی سرسبز کھاد', nameEng: 'DAP Fertilizer', category: 'Fertilizer' }
];

export const INITIAL_CARDS: BusinessCard[] = [];

export const INITIAL_WADAY: PromiseReminder[] = [];

export const INITIAL_INVOICES: MarketInvoice[] = [];

export const INITIAL_PURCHASES: PurchaseInvoice[] = [];

export const INITIAL_RECEIPTS: CollectionReceipt[] = [];

export const INITIAL_PAYMENTS: PaymentVoucher[] = [];

export const INITIAL_EXPENSES: ExpenseRecord[] = [];

export const INITIAL_JOURNAL: JournalEntry[] = [];
