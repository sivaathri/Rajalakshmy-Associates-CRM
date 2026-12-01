import { formatCurrency } from './formatters';

const clean10 = (val) => String(val || '').replace(/\D/g, '').slice(-10);

export const resolveContactFlowStatus = (item, bankLogins = [], leads = []) => {
  if (!item) {
    return {
      label: 'Pending Docs',
      tone: 'bg-slate-100 text-slate-600 border-slate-200',
      subtext: '',
      canMarkCollected: true
    };
  }

  const mob10 = clean10(item.mobile);

  const linkedLogins = (bankLogins || []).filter(b =>
    (item.customerId && b.customerId === item.customerId) ||
    (item.id && b.customerId === item.id) ||
    (mob10.length === 10 && clean10(b.mobile) === mob10)
  );

  const linkedLeads = (leads || []).filter(l =>
    (item.customerId && l.customerId === item.customerId) ||
    (item.id && (l.sourceCustomerId === item.id || l.customerId === item.id)) ||
    (mob10.length === 10 && clean10(l.mobile) === mob10)
  );

  const disbursed = linkedLogins.find(b => b.status === 'Disbursed');
  if (disbursed) {
    const amt = disbursed.disbursementDetails?.loanAmount ?? disbursed.disbursedAmount ?? disbursed.loanAmount;
    const amtLabel = amt ? ` • ${formatCurrency(amt)}` : '';
    return {
      label: 'Disbursed',
      tone: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      subtext: `${disbursed.bankName || 'Bank'}${amtLabel}`,
      canMarkCollected: false
    };
  }

  const inProgress = linkedLogins.find(b => b.status !== 'Rejected');
  if (inProgress) {
    return {
      label: `Bank Login (${inProgress.status || 'In Progress'})`,
      tone: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      subtext: `${inProgress.bankName || 'Bank'}${linkedLogins.length > 1 ? ` (+${linkedLogins.length - 1} more)` : ''}`,
      canMarkCollected: false
    };
  }

  const rejected = linkedLogins.find(b => b.status === 'Rejected');
  if (rejected) {
    return {
      label: 'Rejected',
      tone: 'bg-rose-50 text-rose-800 border-rose-200',
      subtext: `${rejected.bankName || 'Bank'}${rejected.rejectionRemarks ? ` • ${rejected.rejectionRemarks}` : ''}`,
      canMarkCollected: false
    };
  }

  const isDocsCollected =
    item.docCollectionStatus === 'Documents Collected' ||
    linkedLeads.some(l => l.docCollectionStatus === 'Documents Collected') ||
    (Array.isArray(item.documents) && item.documents.length > 0);

  if (isDocsCollected) {
    return {
      label: 'Documents Collected',
      tone: 'bg-teal-50 text-teal-800 border-teal-200',
      subtext: item.documents?.length ? `${item.documents.length} doc(s) uploaded` : 'Ready for Bank Login',
      canMarkCollected: false
    };
  }

  return {
    label: 'Pending Docs',
    tone: 'bg-amber-50 text-amber-800 border-amber-200',
    subtext: 'Awaiting document collection',
    canMarkCollected: true
  };
};
