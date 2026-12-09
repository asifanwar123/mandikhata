import React, { useState, useEffect } from 'react';
import { 
  Building, User, Mail, ShieldCheck, CheckCircle2, Info, X, Plus, 
  Smartphone, Database, Code, CreditCard, DollarSign, Calendar, 
  Search, Check, Trash2, Edit2, AlertCircle, Play, Eye, HelpCircle,
  Copy, ArrowLeft, CloudLightning, Activity, Server, FileCheck, Share2, Sparkles, Send
} from 'lucide-react';
import { RegisteredCompany } from '../App';
import { motion, AnimatePresence } from 'motion/react';

interface SaaSAdminPanelProps {
  tenants: RegisteredCompany[];
  setTenants: React.Dispatch<React.SetStateAction<RegisteredCompany[]>>;
  setCurrentTenantId: (id: string) => void;
  setIsAuthenticated: (auth: boolean) => void;
  setUsername: (name: string) => void;
  setCurrentTab: (tab: string) => void;
  onClose: () => void;
  authToken?: string | null;
  onAdminTokenUpdated?: (token: string, username: string) => void;
  onSwitchWorkspace?: (tenant: RegisteredCompany) => void;
}

interface SaaSPlan {
  id: string;
  name: string;
  price: number;
  billingCycle: 'Monthly' | 'Yearly';
  featureJson: {
    invoicing: boolean;
    reports: boolean;
    backup: boolean;
    multiUser: boolean;
  };
  limitsJson: {
    maxUsers: number;
    maxInvoices: number;
    storageMb: number;
  };
  trialDays: number;
}

interface SaasPayment {
  id: string;
  companyId: string;
  companyName: string;
  ownerName: string;
  ownerPhone: string;
  method: 'JazzCash' | 'EasyPaisa' | 'Raast / Bank Transfer';
  amount: number;
  status: 'pending_review' | 'confirmed' | 'failed';
  referenceNo: string;
  receiptUrl?: string; // or CSS receipt rendering
  paymentDate: string;
  planId: string;
}

interface ProvisioningEvent {
  id: string;
  timestamp: string;
  companyName: string;
  event: string;
  status: 'success' | 'warning' | 'info';
}

const INITIAL_PLANS: SaaSPlan[] = [
  {
    id: 'starter',
    name: 'Starter (بیسک)',
    price: 1500,
    billingCycle: 'Monthly',
    featureJson: { invoicing: true, reports: true, backup: false, multiUser: false },
    limitsJson: { maxUsers: 1, maxInvoices: 300, storageMb: 50 },
    trialDays: 3
  },
  {
    id: 'growth',
    name: 'Growth (پیشہ ورانہ)',
    price: 3500,
    billingCycle: 'Monthly',
    featureJson: { invoicing: true, reports: true, backup: true, multiUser: true },
    limitsJson: { maxUsers: 5, maxInvoices: 1500, storageMb: 500 },
    trialDays: 7
  },
  {
    id: 'enterprise',
    name: 'Enterprise (کاروباری)',
    price: 8000,
    billingCycle: 'Monthly',
    featureJson: { invoicing: true, reports: true, backup: true, multiUser: true },
    limitsJson: { maxUsers: 15, maxInvoices: 99999, storageMb: 5000 },
    trialDays: 14
  }
];

export default function SaaSAdminPanel({
  tenants,
  setTenants,
  setCurrentTenantId,
  setIsAuthenticated,
  setUsername,
  setCurrentTab,
  onClose,
  authToken,
  onAdminTokenUpdated,
  onSwitchWorkspace
}: SaaSAdminPanelProps) {
  const [activeTab, setActiveTab] = useState<'tenants' | 'payments' | 'plans' | 'provisioning' | 'schema' | 'security'>('tenants');
  const [credCurrentSecret, setCredCurrentSecret] = useState('');
  const [credNewUsername, setCredNewUsername] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [credNewMasterPin, setCredNewMasterPin] = useState('');
  const [credStatusMsg, setCredStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isUpdatingCreds, setIsUpdatingCreds] = useState(false);
  
  // Real stored payments & provisioning logs (no hardcoded demo entries)
  const [saasPayments, setSaasPayments] = useState<SaasPayment[]>(() => {
    const saved = localStorage.getItem('saas_payments');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((p: any) => !['PAY-8921', 'PAY-9041', 'PAY-7721'].includes(p?.id));
        }
      } catch {}
    }
    return [];
  });

  const [provisioningLogs, setProvisioningLogs] = useState<ProvisioningEvent[]>(() => {
    const saved = localStorage.getItem('saas_provisioning_logs');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((l: any) => !['LOG-001', 'LOG-002', 'LOG-003', 'LOG-004', 'LOG-005'].includes(l?.id));
        }
      } catch {}
    }
    return [];
  });

  const [plans, setPlans] = useState<SaaSPlan[]>(() => {
    const saved = localStorage.getItem('saas_plans');
    return saved ? JSON.parse(saved) : INITIAL_PLANS;
  });

  const [activePlanSelection, setActivePlanSelection] = useState<SaaSPlan | null>(null);

  // States for MongoDB tenant provisioning orchestrator
  const [orchestratorProgress, setOrchestratorProgress] = useState<{
    isOpen: boolean;
    companyName: string;
    step: number;
    logs: string[];
    complete: boolean;
    needsReauth: boolean;
    pendingForm: any | null;
  }>({
    isOpen: false,
    companyName: '',
    step: 0,
    logs: [],
    complete: false,
    needsReauth: false,
    pendingForm: null,
  });
  const [reauthPinInput, setReauthPinInput] = useState('');
  const [reauthError, setReauthError] = useState('');
  const [isReauthing, setIsReauthing] = useState(false);

  useEffect(() => {
    localStorage.setItem('saas_payments', JSON.stringify(saasPayments));
  }, [saasPayments]);

  useEffect(() => {
    localStorage.setItem('saas_provisioning_logs', JSON.stringify(provisioningLogs));
  }, [provisioningLogs]);

  useEffect(() => {
    localStorage.setItem('saas_plans', JSON.stringify(plans));
  }, [plans]);

  // Handle manual payment approval orchestrator
  const approvePayment = (payId: string) => {
    const payment = saasPayments.find(p => p.id === payId);
    if (!payment) return;

    // 1. Update Payment Status to Confirmed
    setSaasPayments(prev => prev.map(p => p.id === payId ? { ...p, status: 'confirmed' } : p));

    // 2. Flip corresponding company status to ACTIVE & update expiry date
    setTenants(prev => prev.map(comp => {
      if (comp.companyId === payment.companyId) {
        // Find corresponding plan days or add 30 days
        const matchedPlan = plans.find(pl => pl.id === payment.planId);
        const days = matchedPlan ? 30 : 30; // standard 30 days renewal
        const newExpiry = new Date(Date.now() + days * 24 * 3600 * 1000).toISOString().split('T')[0];
        return {
          ...comp,
          status: 'active',
          subscriptionPlan: payment.planId === 'starter' ? 'Starter' : payment.planId === 'growth' ? 'Growth' : 'Enterprise',
          plan: payment.planId === 'starter' ? 'Basic' : payment.planId === 'growth' ? 'Premium' : 'Enterprise',
          expiryDate: newExpiry,
          activationDate: new Date().toISOString().split('T')[0]
        };
      }
      return comp;
    }));

    // 3. Log event
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    setProvisioningLogs(prev => [
      {
        id: `LOG-${Date.now()}`,
        timestamp,
        companyName: payment.companyName,
        event: `ادائیگی موصول شدنی (حوالہ نمبر: ${payment.referenceNo}) برائے رقم ${payment.amount} روپے ایڈمن سے تصدیق کر دی گئی۔ فلیٹ سبسکرپشن چالو کردی گئی۔`,
        status: 'success'
      },
      ...prev
    ]);

    alert(`ادائیگی کامیابی سے تصدیق ہوگئی ہے! کمپنی "${payment.companyName}" کا کلاؤڈ ساس اکاؤنٹ چالو اور فعال (Active) کر دیا گیا ہے۔`);
  };

  const declinePayment = (payId: string) => {
    if (confirm('کیا آپ واقعی یہ رسید مسترد کرنا چاہتے ہیں؟')) {
      setSaasPayments(prev => prev.map(p => p.id === payId ? { ...p, status: 'failed' } : p));
      alert('رسید مسترد کر دی گئی ہے۔ رسید منسوخی صارف کو اپڈیٹ کر دی گئی ہے۔');
    }
  };

  // Switch workspace shortcut
  const handleSwitchWorkspace = (t: RegisteredCompany) => {
    if (onSwitchWorkspace) {
      onSwitchWorkspace(t);
    } else {
      setCurrentTenantId(t.companyId);
      setIsAuthenticated(true);
      setUsername(t.ownerName);
      setCurrentTab('dashboard');
    }
    onClose();
    alert(`آپ کا ورک اسپیس کامیابی سے تبدیل ہو کر "${t.companyName}" کے فلیٹ کے لیے مخصوص ہو چکا ہے۔`);
  };

  // Real MongoDB tenant provisioning pipeline
  const runOnboardingOrchestrator = async (form: any, overrideToken?: string): Promise<boolean> => {
    const slug = form.companyName.toLowerCase().trim()
      .replace(/[\s\W_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'tenant';

    setOrchestratorProgress({
      isOpen: true,
      companyName: form.companyName,
      step: 1,
      logs: [`[PROVISIONING START] Registering "${form.companyName}" in MongoDB...`],
      complete: false,
      needsReauth: false,
      pendingForm: form,
    });
    setReauthError('');

    const generatedId = `COMP-${Date.now()}`;
    const generatedLicense = `MK-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const newCompanyObj: RegisteredCompany = {
      companyId: generatedId,
      companyName: form.companyName.trim(),
      businessType: form.businessType,
      address: form.address.trim() || '',
      city: form.city.trim() || '',
      country: 'پاکستان',
      ownerName: form.ownerName.trim(),
      ownerPhone: form.ownerPhone.trim(),
      emailAddress: form.emailAddress.trim() || '',
      username: form.username.trim(),
      passwordConfirm: form.passwordConfirm.trim(),
      subscriptionPlan: form.plan,
      subscriptionCode: generatedLicense,
      createdAt: new Date().toISOString().split('T')[0],
      licenseCode: generatedLicense,
      activationDate: new Date().toISOString().split('T')[0],
      expiryDate: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
      plan: form.plan,
      status: form.status as any,
      preferredLanguage: 'Urdu',
      preferredCurrency: 'PKR',
    };

    const activeToken = overrideToken || authToken;

    try {
      if (!activeToken) {
        setOrchestratorProgress(prev => ({
          ...prev,
          logs: [...prev.logs, `⚠️ [سیشن ختم]: ایڈمن سیشن ٹوکن موجود نہیں ہے۔ نیچے ماسٹر پن دوبارہ درج کر کے محفوظ کریں۔`],
          complete: true,
          needsReauth: true,
        }));
        return false;
      }

      setOrchestratorProgress(prev => ({
        ...prev,
        step: 2,
        logs: [...prev.logs, `✓ [مرحلہ 1/3]: یوزر کریڈنشلز (${newCompanyObj.username}) کی تصدیق و ہیشنگ جاری ہے...`]
      }));

      const res = await fetch('/api/db/tenants/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify(newCompanyObj),
      });

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json() : { error: 'Server returned an unexpected response.' };

      if (res.status === 401) {
        setOrchestratorProgress(prev => ({
          ...prev,
          logs: [...prev.logs, `⚠️ [سیشن ختم / سرور ری اسٹارٹ]: براہ کرم نیچے ماسٹر پن کوڈ دوبارہ درج کر کے تصدیق کریں اور محفوظ کریں۔`],
          complete: true,
          needsReauth: true,
        }));
        return false;
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'MongoDB میں صارف محفوظ نہیں ہو سکا۔');
      }

      const savedTenant: RegisteredCompany = data.tenant || { ...newCompanyObj, passwordConfirm: '••••••••' };

      setOrchestratorProgress(prev => ({
        ...prev,
        step: 3,
        logs: [
          ...prev.logs,
          `✓ [مرحلہ 2/3]: MongoDB کلیکشن "app_tenants" میں یوزرنیم و ہیش شدہ پاس ورڈ محفوظ ہو گیا۔`,
          `✓ [مرحلہ 3/3]: الگ تھلگ "tenant_${generatedId}" ڈیٹا ڈاکومنٹ (بغیر کسی ڈیمو ڈیٹا کے) تیار ہو گیا۔`,
          `🎉 [کامیابی]: نیا صارف اب اپنے یوزرنیم (${newCompanyObj.username}) اور پاس ورڈ سے لاگ ان کر سکتا ہے!`
        ],
        complete: true,
        needsReauth: false,
        pendingForm: null,
      }));

      setTenants(prev => [...prev, savedTenant]);

      const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
      setProvisioningLogs(prev => [
        {
          id: `LOG-${Date.now()}`,
          timestamp,
          companyName: form.companyName,
          event: `نیا صارف (${newCompanyObj.username}) اور الگ MongoDB ورک اسپیس (tenant_${generatedId}, slug: ${slug}) محفوظ ہو گیا۔`,
          status: 'success'
        },
        ...prev
      ]);
      return true;
    } catch (err: any) {
      const msg = err?.message || 'سرور یا MongoDB سے رابطہ ناکام رہا۔';
      setOrchestratorProgress(prev => ({
        ...prev,
        logs: [...prev.logs, `❌ [خرابی]: ${msg}`],
        complete: true,
        needsReauth: false,
      }));
      alert(`یوزر محفوظ نہیں ہو سکا: ${msg}`);
      return false;
    }
  };

  // New Tenant Form controls
  const [isNewFormVisible, setIsNewFormVisible] = useState(false);
  const [newFormState, setNewFormState] = useState({
    companyName: '',
    businessType: 'Sabzi Mandi Commission Agent',
    address: '',
    city: '',
    ownerName: '',
    ownerPhone: '',
    emailAddress: '',
    username: '',
    passwordConfirm: '',
    plan: 'Basic',
    status: 'trial'
  });

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFormState.companyName.trim() || !newFormState.ownerName.trim() || !newFormState.username.trim()) {
      alert('براہ کرم کمپنی نام، مالک نام اور یوزرنیم پُر کریں!');
      return;
    }
    if (newFormState.passwordConfirm.trim().length < 4) {
      alert('پاس ورڈ کم از کم 4 حروف کا ہونا ضروری ہے۔');
      return;
    }
    setIsNewFormVisible(false);
    const savedOk = await runOnboardingOrchestrator(newFormState);
    if (savedOk) {
      setNewFormState({
        companyName: '',
        businessType: 'Sabzi Mandi Commission Agent',
        address: '',
        city: '',
        ownerName: '',
        ownerPhone: '',
        emailAddress: '',
        username: '',
        passwordConfirm: '',
        plan: 'Basic',
        status: 'trial'
      });
    }
  };

  // Financial Stats summary for MRR / SaaS Dashboard
  const activeCount = tenants.filter(t => t.status === 'active').length;
  const trialCount = tenants.filter(t => t.status === 'trial').length;
  const expiredCount = tenants.filter(t => t.status === 'expired').length;
  
  // Calculate simulated MRR
  const calculatedMRR = tenants.reduce((total, t) => {
    if (t.status === 'active') {
      if (t.subscriptionPlan === 'enterprise' || t.plan === 'Enterprise') return total + 8000;
      if (t.subscriptionPlan === 'growth' || t.plan === 'Premium') return total + 3500;
      return total + 1500; // basic
    }
    return total;
  }, 0);

  return (
    <div className="fixed inset-0 bg-stone-100 z-50 overflow-y-auto p-4 md:p-8 font-sans text-right" dir="rtl">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Top Header Section */}
        <div className="bg-gradient-to-l from-slate-900 via-indigo-950 to-indigo-900 p-6 rounded-2xl border border-indigo-800 shadow-xl flex flex-col md:flex-row justify-between items-center gap-4 text-white">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-2xl border border-indigo-500/30">
              <CloudLightning className="w-8 h-8 animate-pulse text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-wider font-mono text-indigo-400 text-xs bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 rounded-full">SaaS Multi-Tenant Control v1.2</span>
                <span className="bg-emerald-500/20 text-emerald-400 text-[10px] px-2 py-0.5 rounded font-bold border border-emerald-500/30">Single Domain DB Engine</span>
              </div>
              <h1 className="text-2xl font-black mt-1 bg-gradient-to-r from-white to-stone-300 bg-clip-text text-transparent">منڈی کھاتہ ساس سپراڈمن کنٹرولر</h1>
              <p className="text-xs text-indigo-200 mt-1">خودکار پائپ لائن، پیکج پلانز، مینوئل رسیدیں اور ڈیٹابیس کنکشن راؤٹرز کا مانیٹرنگ ڈیش بورڈ</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsNewFormVisible(true)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-md select-none border border-emerald-500"
            >
              <Plus className="w-4 h-4" />
              <span>نیا ساس ادارہ رجسٹر کریں</span>
            </button>
            <button
              onClick={onClose}
              className="bg-stone-800 hover:bg-stone-900 text-white px-4 py-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md border border-stone-700 active:scale-[0.98] select-none text-center"
            >
              <X className="w-4 h-4" />
              <span>ایڈمن پینل بند کریں</span>
            </button>
          </div>
        </div>

        {/* Multi-Tenant SaaS Metrics Row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-xs text-stone-400 font-bold block">کل رجسٹرڈ منڈیاں / کمپنیاں</span>
              <span className="text-2xl font-mono font-black text-slate-800 mt-1 block">{tenants.length}</span>
            </div>
            <div className="p-2.5 bg-slate-50 text-slate-600 rounded-xl border">
              <Building className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-emerald-100 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-xs text-emerald-600 font-bold block">فعال کمپنیاں (Paying Subscribers)</span>
              <span className="text-2xl font-mono font-black text-emerald-700 mt-1 block">{activeCount}</span>
            </div>
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-amber-100 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-xs text-amber-600 font-bold block">مفت ٹرائل اکاؤنٹس (Trials)</span>
              <span className="text-2xl font-mono font-black text-amber-700 mt-1 block">{trialCount}</span>
            </div>
            <div className="p-2.5 bg-amber-50/50 text-amber-600 rounded-xl border border-amber-105">
              <Activity className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-rose-100 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-xs text-rose-600 font-bold block">غیر فعال / زائد المیعاد پورٹلز</span>
              <span className="text-2xl font-mono font-black text-rose-700 mt-1 block">{expiredCount}</span>
            </div>
            <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl border border-rose-100">
              <AlertCircle className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-indigo-150 shadow-sm col-span-2 lg:col-span-1 flex items-center justify-between">
            <div>
              <span className="text-xs text-indigo-600 font-bold block">اندازا ماہانہ کمائی (MRR)</span>
              <span className="text-xl font-mono font-black text-indigo-700 mt-1 block">{calculatedMRR.toLocaleString()} PKR/mo</span>
            </div>
            <div className="p-2.5 bg-indigo-50 text-indigo-650 rounded-xl border border-indigo-100">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Tab Selection Navigation */}
        <div className="bg-white p-2 rounded-xl border border-stone-200 shadow-sm flex flex-wrap gap-1.5">
          <button
            onClick={() => setActiveTab('tenants')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'tenants' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Building className="w-4 h-4" />
            <span>کمپنیاں اور لائسنس کنٹرول ({tenants.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('payments')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'payments' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>رسید مینوئل تصدیق قطار ({saasPayments.filter(p => p.status === 'pending_review').length})</span>
          </button>

          <button
            onClick={() => setActiveTab('plans')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'plans' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <DollarSign className="w-4 h-4" />
            <span>سبسکرپشن پلانز اور لمٹس</span>
          </button>

          <button
            onClick={() => setActiveTab('provisioning')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'provisioning' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>آٹومیشن پائپ لائن لاگز ({provisioningLogs.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('schema')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'schema' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>ماسٹر فلیٹ اسکیما ایکسپلورر</span>
          </button>

          <button
            onClick={() => setActiveTab('security')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'security' 
                ? 'bg-indigo-600 text-white shadow-md' 
                : 'text-stone-600 hover:bg-stone-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>سیکیورٹی و پاس ورڈ (Credentials)</span>
          </button>
        </div>

        {/* Tab 1: Tenants List & Actions */}
        {activeTab === 'tenants' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden text-right">
            <div className="p-4 bg-stone-50 border-b border-stone-200 flex flex-col md:flex-row justify-between items-center gap-3">
              <span className="font-bold text-stone-700 text-xs">رجسٹرڈ بادل اداروں کا سینٹرل ریکارڈ (SaaS Tenant Database)</span>
              <div className="relative text-xs w-full md:w-72">
                <Search className="w-4 h-4 absolute right-3 top-2 text-stone-400" />
                <input 
                  type="text"
                  placeholder="سرچ کمپنی، یا واٹس ایپ..."
                  className="w-full pl-3 pr-9 py-1.5 bg-stone-100 border rounded-lg focus:outline-none focus:bg-white text-stone-900"
                />
              </div>
            </div>

            <div className="overflow-x-auto text-xs">
              <table className="w-full text-right">
                <thead>
                  <tr className="bg-stone-100 border-b text-stone-650 font-bold select-none h-10">
                    <th className="p-3">ادارے کا نام و سلگ</th>
                    <th className="p-3">مالک و واٹس ایپ نمبر</th>
                    <th className="p-3">لاگ ان یوزر نیم / پن کوڈ</th>
                    <th className="p-3">پلان اور لائسنس نجی کوڈ</th>
                    <th className="p-3">معیاد اور اپڈیٹس</th>
                    <th className="p-3 text-center">انتظامی اختیارات</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-stone-800">
                  {tenants.map(t => (
                    <tr key={t.companyId} className="hover:bg-indigo-50/20 transition-colors">
                      <td className="p-3">
                        <div>
                          <span className="font-black text-stone-900 block max-w-xs truncate">{t.companyName}</span>
                          <span className="text-[10px] text-indigo-600 font-mono block select-all mt-0.5" dir="ltr">
                            tenant_{t.companyName.toLowerCase().replace(/[\s\W_]+/g, '_')}.db
                          </span>
                        </div>
                      </td>
                      <td className="p-3 font-medium">
                        <div className="space-y-0.5">
                          <span className="block font-bold">{t.ownerName}</span>
                          <span className="block text-slate-500 font-mono" dir="ltr">{t.ownerPhone}</span>
                        </div>
                      </td>
                      <td className="p-3 font-mono">
                        <div className="space-y-0.5">
                          <span className="block font-bold text-slate-700">{t.username}</span>
                          <span className="block text-emerald-800 font-bold">{t.passwordConfirm}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="space-y-1">
                          <span className={`px-2 py-0.5 text-[10px] rounded font-bold ${
                            t.status === 'active' 
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                              : t.status === 'trial' 
                                ? 'bg-amber-50 text-amber-800 border border-amber-200' 
                                : 'bg-rose-50 text-rose-800 border border-rose-200'
                          }`}>
                            {t.plan || t.subscriptionPlan} • {t.status === 'active' ? 'چالو ہے' : t.status === 'trial' ? 'ہفتہوار ٹرائل' : 'بند شدہ'}
                          </span>
                          <span className="block text-[10px] text-stone-450 font-mono select-all">🔑 {t.licenseCode || t.subscriptionCode}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="space-y-0.5 font-mono">
                          <span className="block text-stone-750">معیاد: {t.expiryDate || 'N/A'}</span>
                          <span className="block text-[10px] text-stone-450">آغاز: {t.createdAt}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex justify-center gap-1.5">
                          <button
                            onClick={() => handleSwitchWorkspace(t)}
                            className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-2 py-1.5 rounded-lg font-bold cursor-pointer transition-all hover:scale-105"
                          >
                            سوئچ کریں
                          </button>
                          <button
                            onClick={() => {
                              const newExp = prompt('نئی تاریخ معیاد درج کریں (YYYY-MM-DD):', t.expiryDate || '2026-07-31');
                              if (newExp) {
                                setTenants(prev => prev.map(comp => comp.companyId === t.companyId ? { ...comp, expiryDate: newExp } : comp));
                                alert('کمپنی کی میعاد تبدیل کر دی گئی ہے۔');
                              }
                            }}
                            className="bg-stone-50 hover:bg-stone-100 border px-1.5 py-1.5 rounded-lg text-stone-700"
                            title="میعاد میں تبدیلی کریں"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm(`کیا آپ واقعی کمپنی "${t.companyName}" کا لائسنس چالو کرنا چاہتے ہیں؟`)) {
                                setTenants(prev => prev.map(comp => comp.companyId === t.companyId ? { ...comp, status: 'active' } : comp));
                                alert('کمپنی کی سبسکرپشن چالو کردی گئی ہے۔');
                              }
                            }}
                            className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 px-1.5 py-1.5 rounded-lg"
                            title="براہ راست چالو کریں"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm(`کیا آپ واقعی کمپنی "${t.companyName}" کا ساس فلیٹ مستقل حذف کرنا چاہتے ہیں؟`)) {
                                setTenants(prev => prev.filter(comp => comp.companyId !== t.companyId));
                                alert('تینینٹ کامیابی سے ڈیلیٹ کردیا گیا۔');
                              }
                            }}
                            className="bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 px-1.5 py-1.5 rounded-lg"
                            title="حذف کریں"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Manual Payments Queue */}
        {activeTab === 'payments' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden text-right space-y-4 p-4 md:p-6">
            <h3 className="text-sm font-black text-indigo-900 flex items-center gap-1.5 border-b pb-2">
              <CreditCard className="w-5 h-5 text-indigo-600" />
              <span>مینوئل جازکیش، ایزی پیسہ، اور بینک ہولڈنگ رسیدیں (Manual SaaS Payments Approval Queue)</span>
            </h3>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              
              {/* Approval Table */}
              <div className="xl:col-span-2 overflow-x-auto text-[11px]">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-stone-50 border-b text-stone-600 font-bold select-none h-10">
                      <th className="p-3 text-right">رقم اور تاریخ</th>
                      <th className="p-3 text-right">درخواست گزار کمپنی</th>
                      <th className="p-3 text-right">ادائیگی گیٹ وے</th>
                      <th className="p-3 text-right">حوالہ نمبر (TXN ID)</th>
                      <th className="p-3 text-right">حالت</th>
                      <th className="p-3 text-center">ایکشنز</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-stone-800">
                    {saasPayments.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50/50">
                        <td className="p-3">
                          <span className="font-extrabold text-stone-900 block">{p.amount.toLocaleString()} PKR</span>
                          <span className="text-[10px] font-mono text-stone-400 block">{p.paymentDate}</span>
                        </td>
                        <td className="p-3">
                          <span className="font-bold underline text-indigo-950 block">{p.companyName}</span>
                          <span className="text-[10px] text-stone-450 block">{p.ownerName} • {p.ownerPhone}</span>
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                            p.method === 'JazzCash' 
                              ? 'bg-rose-50 text-rose-800 border border-rose-200' 
                              : p.method === 'EasyPaisa' 
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                                : 'bg-blue-50 text-blue-800 border border-blue-200'
                          }`}>
                            {p.method}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="font-mono font-black select-all bg-stone-100 px-1 py-0.5 border rounded text-slate-800">{p.referenceNo}</span>
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            p.status === 'confirmed' 
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : p.status === 'pending_review'
                                ? 'bg-amber-50 text-amber-805 border border-amber-250 animate-pulse'
                                : 'bg-stone-100 text-stone-500'
                          }`}>
                            {p.status === 'confirmed' ? 'تصدیق شدہ' : p.status === 'pending_review' ? 'جانچ کا منتظر' : 'مسترد'}
                          </span>
                        </td>
                        <td className="p-3">
                          {p.status === 'pending_review' ? (
                            <div className="flex justify-center gap-1.5">
                              <button
                                onClick={() => approvePayment(p.id)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>منظور کریں</span>
                              </button>
                              <button
                                onClick={() => declinePayment(p.id)}
                                className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-1.5 rounded-lg font-bold cursor-pointer"
                              >
                                مسترد
                              </button>
                            </div>
                          ) : (
                            <div className="text-center text-stone-400 font-bold font-sans">
                              مکمل شدہ
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Payment Receipt Summary Card */}
              <div className="bg-gradient-to-br from-stone-900 to-indigo-950 p-4 rounded-xl border border-stone-800 text-white relative flex flex-col justify-between shadow-lg">
                <div className="absolute top-3 left-3 flex gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                </div>

                <div className="space-y-4">
                  <div className="text-center border-b border-indigo-500/20 pb-2">
                    <span className="text-[10px] uppercase font-mono tracking-wider text-indigo-400">Transaction Evidence</span>
                    <h4 className="text-sm font-black mt-1">بینک / جازکیش اسکرین رسید</h4>
                    <span className="text-[9px] font-sans text-stone-400">ریئل ٹائم کسٹمر رسید پائپ لائن</span>
                  </div>

                  {saasPayments.length > 0 ? (
                    <div className="bg-stone-950/60 p-4 border border-white/5 rounded-lg space-y-3 font-mono text-[10px]">
                      <div className="flex justify-between border-b border-white/5 pb-1">
                        <span className="text-stone-400">Transaction ID</span>
                        <span className="font-bold text-emerald-400">{saasPayments[0].referenceNo}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/5 pb-1">
                        <span className="text-stone-400">Status</span>
                        <span className="text-emerald-400 uppercase">{saasPayments[0].status}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/5 pb-1">
                        <span className="text-stone-400">Company</span>
                        <span className="font-bold">{saasPayments[0].companyName}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/5 pb-1">
                        <span className="text-stone-400">Sender Phone</span>
                        <span className="font-bold">{saasPayments[0].ownerPhone}</span>
                      </div>
                      <div className="flex justify-between border-b border-white/5 pb-1">
                        <span className="text-stone-400">Amount</span>
                        <span className="font-black text-rose-400">PKR {saasPayments[0].amount.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-stone-400">Method</span>
                        <span className="font-bold text-indigo-300">{saasPayments[0].method}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-stone-950/60 p-6 border border-white/5 rounded-lg text-center text-xs text-stone-400">
                      ابھی کوئی ادائیگی کی رسید قطار میں موجود نہیں ہے۔
                    </div>
                  )}

                  <div className="bg-amber-950/20 p-3 border border-amber-500/25 rounded-md text-[9px] text-amber-200 leading-relaxed font-sans">
                    <p className="font-bold flex items-center gap-1 text-amber-300">
                      <Info className="w-3.5 h-3.5 text-amber-300" />
                      <span>رسید تصدیق کا طریقہ کار:</span>
                    </p>
                    <p className="mt-1">نئی ادائیگی موصول ہونے پر آپ یہاں سے تصدیق کر کے صارف کا سبسکرپشن پلان فعال کر سکتے ہیں۔</p>
                  </div>
                </div>

              </div>

            </div>

          </div>
        )}

        {/* Tab 3: SaaS Pricing Plans */}
        {activeTab === 'plans' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden text-right p-4 md:p-6 space-y-6">
            <div className="flex justify-between items-center border-b pb-3 border-stone-100">
              <h3 className="text-sm font-black text-indigo-900 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-indigo-600" />
                <span>سبسکرپشن اور پیکیج پلانز انتظام (Pricing & Feature Limits Orchestration)</span>
              </h3>
              <span className="text-[10px] text-stone-500 bg-slate-100 font-mono px-2.5 py-1 rounded">No Code Change Required to Add Plans</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {plans.map(p => (
                <div key={p.id} className="bg-slate-50 border p-5 rounded-2xl relative shadow-sm flex flex-col justify-between space-y-4">
                  
                  <div className="space-y-2">
                    <span className="bg-indigo-100 text-indigo-800 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">{p.id} tier</span>
                    <h4 className="text-base font-black text-slate-900">{p.name}</h4>
                    
                    <div className="py-2">
                      <span className="text-3xl font-mono font-black text-indigo-950">{p.price.toLocaleString()}</span>
                      <span className="text-xs text-stone-500"> روپے / {p.billingCycle === 'Monthly' ? 'ماہانہ' : 'سالانہ'}</span>
                    </div>

                    <div className="border-t border-slate-200/90 pt-3 space-y-2 text-xs">
                      <span className="font-bold text-slate-800 block mb-1">خصوصیات کا انلاک گائیڈ:</span>
                      <div className="flex items-center gap-1.5 text-stone-700">
                        {p.featureJson.invoicing ? <Check className="w-4 h-4 text-emerald-600" /> : <X className="w-4 h-4 text-rose-500" />}
                        <span>انفراسٹرکچر بلنگ و سیلز اور کمیشن حسابات</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-stone-700">
                        {p.featureJson.reports ? <Check className="w-4 h-4 text-emerald-600" /> : <X className="w-4 h-4 text-rose-500" />}
                        <span>بیک اپ، برآمد پی ڈی ایف اور تمام رپورٹس</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-stone-700">
                        {p.featureJson.multiUser ? <Check className="w-4 h-4 text-emerald-600" /> : <X className="w-4 h-4 text-rose-500" />}
                        <span>کثیر صارفین (Multi-Operator Account)</span>
                      </div>
                    </div>

                    <div className="border-t border-slate-200/90 pt-3 space-y-1.5 text-xs">
                      <span className="font-bold text-slate-800 block">کھاتہ پیکیج حدود (Usage Limits caps):</span>
                      <div className="flex justify-between text-slate-600">
                        <span>زیادہ سے زیادہ یوزرز:</span>
                        <span className="font-mono font-bold text-stone-900">{p.limitsJson.maxUsers} Users</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>زیادہ سے زیادہ انوائسز:</span>
                        <span className="font-mono font-bold text-stone-900">{p.limitsJson.maxInvoices.toLocaleString()} Bills</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>ڈیٹا بیس کلاؤڈ اسٹوریج:</span>
                        <span className="font-mono font-bold text-stone-900">{p.limitsJson.storageMb} MB</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-200 flex justify-end gap-1.5">
                    <button
                      onClick={() => {
                        const newPrice = prompt(`پلان "${p.name}" کی نئی قیمت درج کریں:`, String(p.price));
                        if (newPrice && !isNaN(Number(newPrice))) {
                          setPlans(prev => prev.map(item => item.id === p.id ? { ...item, price: Number(newPrice) } : item));
                          alert('پلان قیمت کامیابی سے تبدیل کردی گئی۔');
                        }
                      }}
                      className="bg-white border text-stone-700 hover:bg-stone-50 px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all"
                    >
                      قیمت تبدیل کریں
                    </button>
                    <button
                      onClick={() => {
                        alert('پیکج فیچر ہولڈر جے ایس او این کنفیگریشن فلیٹ اپڈیٹ ہوچکی ہے۔');
                      }}
                      className="bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer"
                    >
                      مینو تفامیل
                    </button>
                  </div>

                </div>
              ))}
            </div>

            {/* Middle pricing notice from PDF */}
            <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 flex items-start gap-3 text-xs text-amber-900">
              <Info className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <span className="font-bold block">سیکیورٹی اور لائسنس حدود گائیڈ لائن (Feature Gate System):</span>
                <p>سسٹم مڈل ویئر ہر لاگ ان کے وقت اور نئے بل تراشنے کے دوران خودکار بنیادوں پر مربوط ڈیٹابیس حدود (Invoices Check) کو رن کرتا ہے۔ جے ایس او این کنفیگریشن فائل میں رولز کو باآسانی بغیر کسی کوڈ میں تبدیلی کے بدلا جا سکتا ہے۔</p>
              </div>
            </div>

          </div>
        )}

        {/* Tab 4: Provisioning Audit Logs */}
        {activeTab === 'provisioning' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden text-right p-4 md:p-6 space-y-4">
            <h3 className="text-sm font-black text-indigo-900 flex items-center gap-1.5 border-b pb-2">
              <Activity className="w-5 h-5 text-indigo-600" />
              <span>خودکار بادل تخلیق و پائپ لائن آڈٹ لاگز (Automated Tenant Provisioning Events)</span>
            </h3>

            <div className="bg-stone-900 p-4 rounded-lg text-white font-mono text-[11px] h-96 overflow-y-auto space-y-2 leading-relaxed" dir="ltr">
              <p className="text-stone-400 font-bold">[SYSTEM STARTUP] Bootstrap initialized. Connecting MongoDB connection pool (mandi_khata)...</p>
              {provisioningLogs.map(l => (
                <div key={l.id} className="border-b border-stone-850 pb-2 flex flex-col md:flex-row justify-between text-left">
                  <span className="text-stone-400 flex-shrink-0 block md:inline">[{l.timestamp}]</span>
                  <span className="text-emerald-400 font-bold block md:inline md:mx-2">[{l.companyName}]</span>
                  <span className="text-indigo-250 flex-grow text-stone-200">{l.event}</span>
                </div>
              ))}
              <p className="text-stone-400 font-bold">[LIVE SOCKETS] Socket tunnel listening and routing active under port 3000...</p>
            </div>

            <div className="text-xs text-stone-500 space-y-1">
              <p className="font-bold text-stone-700 flex items-center gap-1">
                <Info className="w-4 h-4 text-stone-600" />
                <span>پائپ لائن آڈٹ لاگ تفامیل:</span>
              </p>
              <p>جب بھی کوئی کسٹمر نیا رجسٹریشن فارم بھرتا ہے یا ایڈمن خود نیا ممبر شامل کرتا ہے، اوپر بادل آرکیسٹیٹر (Cloud Orchestrator Pipeline) کے پائپ لائن کے تمام مائگریشن مراحل، ڈیٹا کلوننگ کی ہسٹری ری فیکٹر اور لاک کیجاتی ہے، جو کہ کسی خرابی کی صورت میں رول بیک (Rollback) اور صفائی پوزیشن کی گواہی دیتی ہے۔</p>
            </div>

          </div>
        )}

        {/* Tab 5: Technical System Architecture Schema Explorer */}
        {activeTab === 'schema' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden text-right p-4 md:p-6 space-y-6">
            <h3 className="text-sm font-black text-indigo-900 flex items-center gap-2 border-b pb-3 border-stone-100">
              <Database className="w-5 h-5 text-indigo-600" />
              <span>ایسا کلاؤڈ ساس ڈیٹا بیس آرکیٹیکچر گائیڈ لائن (SaaS ERD & Schema Blueprint Schema Map)</span>
            </h3>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Box 1: Master Database Schema representation */}
              <div className="bg-stone-50 border-2 border-indigo-100 p-5 rounded-2xl space-y-3">
                <h4 className="font-extrabold text-xs text-indigo-905 flex items-center gap-1 bg-indigo-50 px-2.5 py-1 rounded inline-block">
                  <Server className="w-4 h-4 text-indigo-600" />
                  <span>Master / Control DB Schema Structure (ایک مرکزی ڈیٹا بیس)</span>
                </h4>
                <p className="text-xs text-stone-500 leading-relaxed font-sans">
                  پورے نظام کے تمام ساس کنٹرولز اور کمپنیاں اس ڈیٹا بیس بلیک باکس کے ذریعے پائپ لائن سے منسلک رہتی ہیں۔
                </p>

                <div className="space-y-3 font-mono text-[10.5px]">
                  
                  {/* Collection app_tenants */}
                  <div className="bg-white p-3 rounded-lg border shadow-xs space-y-1">
                    <span className="font-bold text-blue-900 block border-b pb-1">📊 Collection 1: app_tenants (اداریاتی کلینٹ لسٹ)</span>
                    <p className="text-stone-450 text-[10px] py-1 font-sans">سسٹم آڈٹ اور ٹیننٹ لاگ ان انفارمیشن ہولڈرز</p>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700">
                      <span>_id : ObjectId</span>
                      <span>companyId : String (Unique Index)</span>
                      <span>companyName : String</span>
                      <span>passwordHash : String (scrypt)</span>
                      <span>status : 'trial' | 'active' | 'expired'</span>
                      <span>ownerPhone : String</span>
                    </div>
                  </div>

                  {/* Collection app_config */}
                  <div className="bg-white p-3 rounded-lg border shadow-xs space-y-1">
                    <span className="font-bold text-blue-900 block border-b pb-1">📊 Collection 2: app_config (سیکیورٹی و سسٹم ترتیبات)</span>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700">
                      <span>_id : ObjectId</span>
                      <span>key : String (Unique Index)</span>
                      <span>passcodeHash : String (scrypt)</span>
                      <span>updatedAt : Date</span>
                    </div>
                  </div>

                  {/* Collection tenant_states */}
                  <div className="bg-white p-3 rounded-lg border shadow-xs space-y-1">
                    <span className="font-bold text-blue-900 block border-b pb-1">📊 Collection 3: tenant_states (مرکزی ٹیننٹ اسنیپ شاٹ)</span>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700">
                      <span>_id : ObjectId</span>
                      <span>tenantKey : String (Unique Index)</span>
                      <span>state : BSON Document</span>
                      <span>updatedAt : Date</span>
                    </div>
                  </div>

                </div>
              </div>

              {/* Box 2: Tenant Isolated Document Structure */}
              <div className="bg-stone-50 border-2 border-emerald-100 p-5 rounded-2xl space-y-3">
                <h4 className="font-extrabold text-xs text-emerald-905 flex items-center gap-1 bg-emerald-50 px-2.5 py-1 rounded inline-block">
                  <FileCheck className="w-4 h-4 text-emerald-600" />
                  <span>Tenant Isolated MongoDB Document Structure (ہر کسٹمر کا الگ ریکارڈ)</span>
                </h4>
                <p className="text-xs text-stone-500 leading-relaxed font-sans">
                  ہر کمپنی کا ڈیٹا الگ tenantKey دستاویز میں محفوظ ہوتا ہے۔ یہ MongoDB کلیکشن کسٹمرز، رسیدیں، انوائسز اور روزنامچہ کھاتہ جات کو محفوظ کرتا ہے۔
                </p>

                <div className="space-y-3 font-mono text-[10.5px]">

                  {/* Nested Array accounts */}
                  <div className="bg-white p-3 rounded-lg border shadow-xs space-y-1">
                    <span className="font-bold text-emerald-800 block border-b pb-1">📋 state.accounts (کھاتہ جات لسٹ)</span>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700">
                      <span>id : String (Account No)</span>
                      <span>name : String (Urdu Name)</span>
                      <span>type : 'Asset' | 'Liability' | ...</span>
                      <span>openingBalance : Number</span>
                    </div>
                  </div>

                  {/* Nested Array invoices */}
                  <div className="bg-white p-3 rounded-lg border shadow-xs space-y-1">
                    <span className="font-bold text-emerald-800 block border-b pb-1">📋 state.invoices (بل منڈی بلنگ)</span>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700">
                      <span>id : String (Invoice ID)</span>
                      <span>date : String (ISO Date)</span>
                      <span>customerId : String</span>
                      <span>grossTotal : Number</span>
                      <span>netTotal : Number</span>
                    </div>
                  </div>

                  {/* Integration Middleware */}
                  <div className="bg-emerald-800 text-white p-3.5 rounded-lg shadow-sm space-y-2 font-sans text-xs">
                    <span className="font-bold block border-b pb-1 flex items-center gap-1">
                      <Code className="w-3.5 h-3.5" />
                      <span>کیسے MongoDB راؤٹر کام کرتا ہے (Bearer Auth Router):</span>
                    </span>
                    <p className="text-[10px] leading-relaxed opacity-95">
                      راؤٹر مڈل ویئر تصدیق شدہ Bearer سیشن ٹوکن سے کمپنی کی ٹیننٹ آئی ڈی (tenantKey) پڑھتا ہے اور BSON سینیٹائزیشن کے ساتھ تمام ڈیٹا صرف متعلقہ کمپنی کے MongoDB دستاویز میں محفوظ کرتا ہے۔
                    </p>
                  </div>

                </div>

              </div>

            </div>

          </div>
        )}

        {/* Tab 6: Admin Username, Password & Master PIN Update */}
        {activeTab === 'security' && (
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-6 max-w-xl mx-auto text-right space-y-5">
            <div className="border-b pb-3">
              <h3 className="text-sm font-black text-indigo-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-600" />
                <span>ایڈمن یوزرنیم، پاس ورڈ اور ماسٹر پن اپڈیٹ کریں</span>
              </h3>
              <p className="text-xs text-stone-500 mt-1">
                یہاں سے آپ اپنا ایڈمن لاگ ان یوزرنیم، پاس ورڈ اور ماسٹر پن (Master PIN) تبدیل کر کے MongoDB میں محفوظ طریقے سے اپڈیٹ کر سکتے ہیں۔
              </p>
            </div>

            {credStatusMsg && (
              <div
                className={`p-3 rounded-lg text-xs font-bold border ${
                  credStatusMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {credStatusMsg.text}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!authToken) {
                  setCredStatusMsg({ type: 'error', text: 'سیشن ٹوکن موجود نہیں ہے۔ براہ کرم دوبارہ لاگ ان کریں۔' });
                  return;
                }
                setIsUpdatingCreds(true);
                setCredStatusMsg(null);
                try {
                  const res = await fetch('/api/auth/update-admin', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${authToken}`,
                    },
                    body: JSON.stringify({
                      currentSecret: credCurrentSecret,
                      newUsername: credNewUsername,
                      newPassword: credNewPassword,
                      newMasterPin: credNewMasterPin,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok || !data.ok) {
                    setCredStatusMsg({ type: 'error', text: data.error || 'تبدیلی محفوظ نہیں ہو سکی۔' });
                    return;
                  }
                  if (data.token && onAdminTokenUpdated) {
                    onAdminTokenUpdated(data.token, data.username || 'Admin');
                  }
                  setCredCurrentSecret('');
                  setCredNewPassword('');
                  setCredNewMasterPin('');
                  setCredStatusMsg({
                    type: 'success',
                    text: `کامیابی! ایڈمن یوزرنیم (${data.username || 'Admin'})، پاس ورڈ اور ماسٹر پن اپڈیٹ ہو گئے ہیں۔`,
                  });
                } catch {
                  setCredStatusMsg({ type: 'error', text: 'سرور سے رابطہ ممکن نہیں ہو سکا۔' });
                } finally {
                  setIsUpdatingCreds(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-stone-700 mb-1">موجودہ پاس ورڈ یا ماسٹر پن * :</label>
                <input
                  type="password"
                  value={credCurrentSecret}
                  onChange={(e) => setCredCurrentSecret(e.target.value)}
                  placeholder="تصدیق کیلئے موجودہ پاس ورڈ یا پن درج کریں"
                  className="w-full p-2.5 border rounded-lg font-mono text-left"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">نیا ایڈمن یوزرنیم (اختیاری - ڈیفالٹ Admin):</label>
                <input
                  type="text"
                  value={credNewUsername}
                  onChange={(e) => setCredNewUsername(e.target.value)}
                  placeholder="Admin"
                  className="w-full p-2.5 border rounded-lg font-mono text-left"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">نیا ایڈمن پاس ورڈ (کم از کم 4 حروف، خالی چھوڑنے پر پرانا برقرار):</label>
                <input
                  type="password"
                  value={credNewPassword}
                  onChange={(e) => setCredNewPassword(e.target.value)}
                  placeholder="نیا پاس ورڈ درج کریں"
                  className="w-full p-2.5 border rounded-lg font-mono text-left"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">نیا ماسٹر پن کوڈ (Master PIN - کم از کم 4 حروف، خالی چھوڑنے پر پرانا برقرار):</label>
                <input
                  type="password"
                  value={credNewMasterPin}
                  onChange={(e) => setCredNewMasterPin(e.target.value)}
                  placeholder="نیا ماسٹر پن درج کریں"
                  className="w-full p-2.5 border rounded-lg font-mono text-left"
                />
              </div>

              <button
                type="submit"
                disabled={isUpdatingCreds}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-lg cursor-pointer transition-all disabled:opacity-60"
              >
                {isUpdatingCreds ? 'اپڈیٹ ہو رہا ہے...' : 'نیا یوزرنیم، پاس ورڈ اور ماسٹر پن محفوظ کریں'}
              </button>
            </form>
          </div>
        )}

      </div>

      {/* NEW SAAS TENANT LAUNCH ORCHESTRATOR MODAL OVERLAY */}
      {orchestratorProgress.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-55 flex justify-center items-center p-4 text-right" dir="rtl">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden border-t-8 border-indigo-600 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-slate-50 p-4 border-b flex justify-between items-center">
              <span className="text-xs font-black text-indigo-905 flex items-center gap-1.5">
                <CloudLightning className="w-4 h-4 text-indigo-600 animate-bounce" />
                <span>خودکار بادل رجسٹریشن آرکیسٹیٹر پائپ لائن</span>
              </span>
              <span className="text-[9px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded uppercase font-mono tracking-wider font-bold">Orchestrator pipeline active</span>
            </div>

            <div className="p-6 space-y-4">
              <div className="text-center font-sans space-y-1">
                <span className="text-[10px] text-stone-400 font-bold block">LAUNCHING NEW SAAS TENANT DATABASE</span>
                <h4 className="text-lg font-black text-slate-900">کمپنی: {orchestratorProgress.companyName}</h4>
                <div className="flex justify-center items-center py-2">
                  {!orchestratorProgress.complete ? (
                    <div className="animate-spin rounded-full h-8 w-8 border-4 border-indigo-200 border-t-indigo-600"></div>
                  ) : (
                    <div className="p-2 bg-emerald-100 text-emerald-600 rounded-full">
                      <CheckCircle2 className="w-8 h-8 font-bold" />
                    </div>
                  )}
                </div>
              </div>

              {/* Progress Stage Items */}
              <div className="bg-slate-950 p-4 rounded-xl text-mono text-[10px] text-slate-100 space-y-1.5 leading-relaxed max-h-52 overflow-y-auto">
                {orchestratorProgress.logs.map((log, index) => (
                  <p key={index}>{log}</p>
                ))}
              </div>

              {orchestratorProgress.needsReauth && orchestratorProgress.pendingForm && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!reauthPinInput.trim()) return;
                    setIsReauthing(true);
                    setReauthError('');
                    try {
                      const res = await fetch('/api/auth/verify-admin', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ passcode: reauthPinInput }),
                      });
                      const data = await res.json();
                      if (!res.ok || !data.ok || !data.token) {
                        setReauthError(data.error || 'ماسٹر پن غلط ہے۔');
                        return;
                      }
                      if (onAdminTokenUpdated) {
                        onAdminTokenUpdated(data.token, 'Admin');
                      }
                      const formToRetry = orchestratorProgress.pendingForm;
                      setReauthPinInput('');
                      const ok = await runOnboardingOrchestrator(formToRetry, data.token);
                      if (ok) {
                        setNewFormState({
                          companyName: '',
                          businessType: 'Sabzi Mandi Commission Agent',
                          address: '',
                          city: '',
                          ownerName: '',
                          ownerPhone: '',
                          emailAddress: '',
                          username: '',
                          passwordConfirm: '',
                          plan: 'Basic',
                          status: 'trial',
                        });
                      }
                    } catch {
                      setReauthError('سرور سے رابطہ ممکن نہیں ہو سکا۔');
                    } finally {
                      setIsReauthing(false);
                    }
                  }}
                  className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2.5 text-xs"
                >
                  <p className="font-bold text-amber-900">
                    سیشن کی دوبارہ تصدیق کیلئے اپنا ماسٹر پن کوڈ درج کریں:
                  </p>
                  {reauthError && (
                    <p className="text-rose-700 font-bold">{reauthError}</p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={reauthPinInput}
                      onChange={(e) => setReauthPinInput(e.target.value)}
                      placeholder="Master PIN درج کریں"
                      className="flex-1 p-2 border border-amber-300 rounded-lg font-mono text-center bg-white outline-none"
                      required
                      autoFocus
                    />
                    <button
                      type="submit"
                      disabled={isReauthing}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {isReauthing ? 'تصدیق...' : 'تصدیق و محفوظ کریں'}
                    </button>
                  </div>
                </form>
              )}

              {orchestratorProgress.complete ? (
                <button
                  onClick={() => {
                    setOrchestratorProgress(prev => ({ ...prev, isOpen: false, needsReauth: false }));
                  }}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition-all text-xs shadow-md cursor-pointer"
                >
                  اورکیسٹیٹر پائپ لائن پینل بند کریں
                </button>
              ) : (
                <p className="text-[10px] text-stone-400 font-bold text-center">ڈیٹا بیس مائگریشن مینوئل رن اور کلاؤڈ لمٹس کنفیگریشن رن ہو رہی ہے، براہ کرم انتظار کریں...</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE NEW TENANT MANUALLY MODAL FORM */}
      {isNewFormVisible && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-55 flex justify-center items-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full border-t-8 border-emerald-600 shadow-2xl animate-in fade-in zoom-in-95 duration-200 overflow-hidden text-stone-850">
            
            <div className="p-4 bg-slate-50 border-b border-stone-200 flex justify-between items-center">
              <span className="font-black text-xs text-emerald-800 flex items-center gap-1">
                <Building className="w-5 h-5 text-emerald-600" />
                <span>نیا بادل منڈی ادارہ شامل کریں (Manual SaaS Creation Platform)</span>
              </span>
              <button 
                onClick={() => setIsNewFormVisible(false)}
                className="text-stone-400 hover:text-stone-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTenant} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1 text-stone-700">نام کمپنی / منڈی کا نام * :</label>
                  <input
                    type="text"
                    value={newFormState.companyName}
                    onChange={(e) => setNewFormState({...newFormState, companyName: e.target.value})}
                    className="w-full p-2 border rounded-lg"
                    required
                    placeholder="مثال: حاجی یٰسین کمیشن ایجنٹ"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1 text-stone-700">مالک کا پورا نام * :</label>
                  <input
                    type="text"
                    value={newFormState.ownerName}
                    onChange={(e) => setNewFormState({...newFormState, ownerName: e.target.value})}
                    className="w-full p-2 border rounded-lg"
                    required
                    placeholder="مثال: حاجی یٰسین بلوچ"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-stone-700">موبائل / واٹس ایپ نمبر * :</label>
                  <input
                    type="text"
                    value={newFormState.ownerPhone}
                    onChange={(e) => setNewFormState({...newFormState, ownerPhone: e.target.value})}
                    className="w-full p-2 border rounded-lg font-mono text-left"
                    required
                    placeholder="03001234567"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-stone-700">لاگ ان یوزرنیم (یوزر نیم) * :</label>
                  <input
                    type="text"
                    value={newFormState.username}
                    onChange={(e) => setNewFormState({...newFormState, username: e.target.value})}
                    className="w-full p-2 border rounded-lg font-mono text-left"
                    required
                    placeholder="mandi_yaseen"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-stone-700">پاس ورڈ (پن کوڈ) * :</label>
                  <input
                    type="text"
                    value={newFormState.passwordConfirm}
                    onChange={(e) => setNewFormState({...newFormState, passwordConfirm: e.target.value})}
                    className="w-full p-2 border rounded-lg font-mono text-left"
                    required
                    placeholder="1234"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 text-stone-700">پلان پیکیج :</label>
                  <select
                    value={newFormState.plan}
                    onChange={(e) => setNewFormState({...newFormState, plan: e.target.value})}
                    className="w-full p-2 border rounded-lg h-9"
                  >
                    <option value="Basic">Basic (بیسک پیکیج)</option>
                    <option value="Premium">Premium (پیشہ ورانہ)</option>
                    <option value="Enterprise">Enterprise (کاروباری پیکیج)</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block font-bold mb-1 text-stone-700">دکان کا مکمل پتہ :</label>
                  <input
                    type="text"
                    value={newFormState.address}
                    onChange={(e) => setNewFormState({...newFormState, address: e.target.value})}
                    className="w-full p-2 border rounded-lg"
                    placeholder="شاپ نمبر 2، سبزی منڈی روڈ لودھراں"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t">
                <button
                  type="button"
                  onClick={() => setIsNewFormVisible(false)}
                  className="bg-stone-100 hover:bg-stone-200 border border-stone-300 px-5 py-2.5 rounded-lg text-stone-950 font-bold cursor-pointer flex items-center justify-center transition-all active:scale-[0.98] mt-0 text-center select-none"
                >
                  منسوخ کریں
                </button>
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-lg font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] select-none text-center"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>آرکیسٹیٹر پائپ لائن رن کریں</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}
