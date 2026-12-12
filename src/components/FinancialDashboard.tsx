import React, { useMemo, useState } from 'react';
import {
  ActionTier,
  AnalyticsSummary,
  SchoolProfile,
  StudentFinancialSummary,
  StatusCategory,
  ToleranceConfig,
} from '../types';
import { formatCurrency } from '../utils/numberToWords';
import { sortClassList } from '../utils/classOrder';
import { formatDateOnly } from '../utils/dateUtils';
import { MONTH_WISE_OUTSTANDING_ORDER } from '../utils/analyticsEngine';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Bus,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Eye,
  EyeOff,
  Flame,
  FlaskConical,
  GraduationCap,
  Layers,
  Percent,
  Receipt,
  Shirt,
  Sparkles,
  Table,
  Tag,
  Target,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface FinancialDashboardProps {
  analytics: AnalyticsSummary;
  studentSummaries: StudentFinancialSummary[];
  schoolProfile: SchoolProfile;
  tolerance: ToleranceConfig;
  selectedStatusFilter: StatusCategory | 'ALL' | 'INACTIVE';
  onSelectStatusFilter: (status: StatusCategory | 'ALL' | 'INACTIVE') => void;
  selectedActionFilter: ActionTier | 'ALL';
  onSelectActionFilter: (action: ActionTier | 'ALL') => void;
  selectedClassFilter: string;
  onSelectClassFilter: (className: string) => void;
  classList: string[];
  onNavigateToLedger?: () => void;
}

const REVEALED_CARDS_STORAGE_KEY = 'school_fee_revealed_cards_v2';
type MonthTierStudents = Record<ActionTier, Array<{ summary: StudentFinancialSummary; amount: number }>>;

export const FinancialDashboard: React.FC<FinancialDashboardProps> = ({
  analytics,
  studentSummaries,
  schoolProfile,
  tolerance,
  selectedStatusFilter,
  onSelectStatusFilter,
  selectedActionFilter,
  onSelectActionFilter,
  selectedClassFilter,
  onSelectClassFilter,
  classList,
  onNavigateToLedger,
}) => {
  const currencySymbol = schoolProfile?.currencySymbol || '₹';
  const hasStandardFeeBaseline = !String(schoolProfile?.schoolName || '').toLowerCase().includes('sri gayatri');
  const [selectedMetricKey, setSelectedMetricKey] = useState<string | null>(null);
  const [expandedMonthTier, setExpandedMonthTier] = useState<{ monthKey: string; tier: ActionTier | 'ALL' } | null>(null);

  const monthlyTierStudents = useMemo<Record<string, MonthTierStudents>>(() => {
    const monthNumbers = new Map(MONTH_WISE_OUTSTANDING_ORDER.map((month) => [month.key, String(month.monthNumber).padStart(2, '0')]));
    const result: Record<string, MonthTierStudents> = {};
    studentSummaries.filter((summary) => summary.student.isActive).forEach((summary) => {
      const balances = new Map<string, number>();
      summary.installments.forEach((installment) => {
        if (installment.balanceAmount <= 0) return;
        const monthKey = MONTH_WISE_OUTSTANDING_ORDER.find((month) => monthNumbers.get(month.key) === installment.dueDate.slice(5, 7))?.key;
        if (!monthKey) return;
        balances.set(monthKey, (balances.get(monthKey) || 0) + installment.balanceAmount);
      });
      // Put each student in only their earliest outstanding month. This keeps
      // later month totals from counting students who are already overdue.
      const firstDueMonth = MONTH_WISE_OUTSTANDING_ORDER.find((month) => balances.has(month.key));
      if (firstDueMonth) {
        result[firstDueMonth.key] ||= { ACTION_REQUIRED: [], PERMISSION_SLIP: [], ID_CARD: [] };
        result[firstDueMonth.key][summary.actionTier].push({ summary, amount: balances.get(firstDueMonth.key) || 0 });
      }
    });
    return result;
  }, [studentSummaries]);

  // Per-card/subcard visibility state: By default all numbers are hidden (masked)
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(REVEALED_CARDS_STORAGE_KEY);
      return saved !== null ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const isCardRevealed = (cardKey: string) => !!revealedCards[cardKey];

  const toggleCardReveal = (cardKey: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRevealedCards((prev) => {
      const updated = { ...prev, [cardKey]: !prev[cardKey] };
      try {
        localStorage.setItem(REVEALED_CARDS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const allCardKeys = [
    'active_students',
    'actual_school_fees',
    'concession',
    'committed_school_fees',
    'committed_transport_fees',
    'committed_old_fees',
    'committed_books_fees',
    'committed_annual_day_fees',
    'total_committed_fees',
    'total_collected',
    'total_due',
    'due_till_date',
    'today_must_collect',
  ];

  const areAllCardsRevealed = useMemo(() => {
    return allCardKeys.every((k) => !!revealedCards[k]);
  }, [revealedCards]);

  const toggleAllCardsReveal = () => {
    if (areAllCardsRevealed) {
      setRevealedCards({});
      try {
        localStorage.setItem(REVEALED_CARDS_STORAGE_KEY, JSON.stringify({}));
      } catch {}
    } else {
      const allTrue: Record<string, boolean> = {};
      allCardKeys.forEach((k) => {
        allTrue[k] = true;
      });
      setRevealedCards(allTrue);
      try {
        localStorage.setItem(REVEALED_CARDS_STORAGE_KEY, JSON.stringify(allTrue));
      } catch {}
    }
  };

  const {
    totalStudents,
    activeStudents,
    totalActualRevenue = 0,
    totalCommittedRevenue = 0,
    totalExpectedTillDate = 0,
    totalCollectedTillDate = 0,
    totalCashCollected = 0,
    totalUpiCollected = 0,
    totalOverdueDeficitTillDate = 0,
    totalOverallDue = 0,
    collectionEfficiencyPercent = 0,
    todayCollection = 0,
    todayCash = 0,
    todayUpi = 0,
    totalConcessionGiven = 0,
    concessionStudentsCount = 0,
    totalTransactionsCount = 0,
    averageReceiptAmount = 0,
    dailyTargetRunRate,
    categoryCounts,
    actionTierCounts,
    headWiseBifurcation = [],
    monthWiseOutstandingAnalysis = [],
  } = analytics;

  // Actual fee fallback
  const actualStandardFeeSum = totalActualRevenue > 0 ? totalActualRevenue : totalCommittedRevenue + totalConcessionGiven;

  // Headwise breakdown maps for Set 2
  const feeHeadMap = useMemo(() => {
    const school = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('school') || h.headName.toLowerCase().includes('tuition'));
    const transport = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('transport') || h.headName.toLowerCase().includes('bus'));
    const books = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('book'));
    const dress = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('dress') || h.headName.toLowerCase().includes('uniform'));
    const oldDue = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('old') || h.headName.toLowerCase().includes('due'));
    const annualDay = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('annual day fees'));
    const unmapped = headWiseBifurcation.find((h) => h.headName.toLowerCase().includes('unmapped') || h.headName.toLowerCase().includes('advance'));

    return { school, transport, books, dress, oldDue, annualDay, unmapped };
  }, [headWiseBifurcation]);

  // Percentage calculations
  const allTimeCashPct = totalCollectedTillDate > 0 ? Math.round((totalCashCollected / totalCollectedTillDate) * 100) : 0;
  const allTimeUpiPct = totalCollectedTillDate > 0 ? Math.round((totalUpiCollected / totalCollectedTillDate) * 100) : 0;

  const headBreakdownRows = useMemo(() => {
    const rows = [
      { key: 'school', label: 'School Fees', stat: feeHeadMap.school },
      { key: 'transport', label: 'Transport Fees', stat: feeHeadMap.transport },
      { key: 'old', label: 'Old Fees', stat: feeHeadMap.oldDue },
      { key: 'books', label: 'Books Fees', stat: feeHeadMap.books },
      { key: 'annual_day', label: 'Annual Day Fees', stat: feeHeadMap.annualDay },
    ];
    return rows.map((row) => ({
      ...row,
      committed: row.stat?.totalCommitted || 0,
      collected: row.stat?.totalCollected || 0,
      due: row.stat?.totalBalanceDue || 0,
      dueTillDate: row.stat?.totalDueTillDate || 0,
      students: row.stat?.activeStudentsCount || 0,
    }));
  }, [feeHeadMap]);

  const committedTransportFees = feeHeadMap.transport?.totalCommitted || 0;
  const committedOldFees = feeHeadMap.oldDue?.totalCommitted || 0;
  const committedBooksFees = feeHeadMap.books?.totalCommitted || 0;
  const committedAnnualDayFees = feeHeadMap.annualDay?.totalCommitted || 0;
  const totalCommittedFees =
    totalCommittedRevenue + committedTransportFees + committedOldFees + committedBooksFees + committedAnnualDayFees;
  const todayMustCollect = dailyTargetRunRate?.targetDailyAmount || 0;

  const metricCards = [
    {
      key: 'active_students',
      title: 'No. of Active Students',
      value: String(activeStudents),
      note: 'Active records only',
      icon: Users,
      tone: 'blue',
      valueType: 'count',
    },
    {
      key: 'actual_school_fees',
      title: hasStandardFeeBaseline ? 'Actual School Fees' : 'Standard Fee Baseline',
      value: hasStandardFeeBaseline ? actualStandardFeeSum : 'Not supplied',
      note: hasStandardFeeBaseline ? 'Standard class fee total' : 'Workbook only lists committed fees',
      icon: GraduationCap,
      tone: 'slate',
      valueType: hasStandardFeeBaseline ? undefined : 'count',
      disabled: !hasStandardFeeBaseline,
    },
    {
      key: 'concession',
      title: 'Concession',
      value: hasStandardFeeBaseline ? totalConcessionGiven : 'Not supplied',
      note: hasStandardFeeBaseline ? `${concessionStudentsCount} students` : 'Standard fee rates were not in the workbook',
      icon: Percent,
      tone: 'purple',
      valueType: hasStandardFeeBaseline ? undefined : 'count',
      disabled: !hasStandardFeeBaseline,
    },
    {
      key: 'committed_school_fees',
      title: 'Committed School Fees',
      value: totalCommittedRevenue,
      note: 'After concession',
      icon: Building2,
      tone: 'blue',
    },
    {
      key: 'committed_transport_fees',
      title: 'Committed Transport Fees',
      value: committedTransportFees,
      note: `${feeHeadMap.transport?.activeStudentsCount || 0} students`,
      icon: Bus,
      tone: 'amber',
    },
    {
      key: 'committed_old_fees',
      title: 'Committed Old Fees',
      value: committedOldFees,
      note: `${feeHeadMap.oldDue?.activeStudentsCount || 0} students`,
      icon: Clock,
      tone: 'rose',
    },
    {
      key: 'committed_books_fees',
      title: 'Committed Books Fees',
      value: committedBooksFees,
      note: `${feeHeadMap.books?.activeStudentsCount || 0} students`,
      icon: BookOpen,
      tone: 'emerald',
    },
    {
      key: 'committed_annual_day_fees',
      title: 'Committed Annual Day Fees',
      value: committedAnnualDayFees,
      note: `${feeHeadMap.annualDay?.activeStudentsCount || 0} students · due 9 Dec 2026`,
      icon: Award,
      tone: 'purple',
    },
    {
      key: 'total_committed_fees',
      title: 'Total Committed Fees',
      value: totalCommittedFees,
      note: 'School + transport + old + books + Annual Day',
      icon: Layers,
      tone: 'indigo',
    },
    {
      key: 'total_collected',
      title: 'Total Collected',
      value: totalCollectedTillDate,
      note: `${collectionEfficiencyPercent}% of due-till-date efficiency`,
      icon: Wallet,
      tone: 'emerald',
    },
    {
      key: 'total_due',
      title: 'Total Due',
      value: totalOverallDue,
      note: 'All pending balances',
      icon: Receipt,
      tone: 'rose',
    },
    {
      key: 'due_till_date',
      title: 'Due Till Date',
      value: totalOverdueDeficitTillDate,
      note: `Payable till date: ${formatCurrency(totalExpectedTillDate, currencySymbol)}`,
      icon: AlertCircle,
      tone: 'orange',
    },
    {
      key: 'today_must_collect',
      title: 'Today You Must Collect',
      value: todayMustCollect,
      note: `${dailyTargetRunRate?.daysRemainingInCycle || 0} working days till ${dailyTargetRunRate?.collectionDeadline ? formatDateOnly(dailyTargetRunRate.collectionDeadline, 'short') : 'deadline'}`,
      icon: Target,
      tone: 'slate',
    },
  ];

  const selectedMetric = metricCards.find((card) => card.key === selectedMetricKey);

  const getMetricBreakdownValue = (cardKey: string, row: (typeof headBreakdownRows)[number]) => {
    if (cardKey.includes('committed') || cardKey === 'actual_school_fees' || cardKey === 'concession') return row.committed;
    if (cardKey === 'total_collected') return row.collected;
    if (cardKey === 'due_till_date' || cardKey === 'today_must_collect') return row.dueTillDate;
    if (cardKey === 'total_due') return row.due;
    return row.committed;
  };

  const metricToneClasses: Record<string, string> = {
    blue: 'border-blue-200 bg-blue-50/70 text-blue-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    slate: 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    purple: 'border-purple-200 bg-purple-50/70 text-purple-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    amber: 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    rose: 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    emerald: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    indigo: 'border-indigo-200 bg-indigo-50/70 text-indigo-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    orange: 'border-orange-200 bg-orange-50/70 text-orange-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
  };

  const getHeadIcon = (headName: string) => {
    const lower = headName.toLowerCase();
    if (lower.includes('school') || lower.includes('tuition')) {
      return <GraduationCap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
    if (lower.includes('transport') || lower.includes('bus')) {
      return <Bus className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    }
    if (lower.includes('old') || lower.includes('due') || lower.includes('previous')) {
      return <Clock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />;
    }
    if (lower.includes('book') || lower.includes('stationery')) {
      return <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    }
    if (lower.includes('uniform') || lower.includes('dress')) {
      return <Shirt className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
    }
    if (lower.includes('lab') || lower.includes('computer') || lower.includes('science')) {
      return <FlaskConical className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />;
    }
    return <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />;
  };

  return (
    <section id="financial-dashboard" className="space-y-4">
      {/* Top Header Controls Bar for Dedicated Page */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {onNavigateToLedger && (
            <button
              type="button"
              onClick={onNavigateToLedger}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition-colors shrink-0 cursor-pointer"
              title="Return to Student Ledger"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Ledger</span>
            </button>
          )}

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-xs shrink-0">
              <Coins className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                  Financial Analytics & Fee Health
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-700/50">
                  AY {schoolProfile.academicYear || '2026-27'}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-300/60 dark:border-indigo-700/50">
                  Dedicated View
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Comprehensive fee realization, headwise bifurcation, deficit tracking & daily collection targets
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
          {/* Eye Icon: Toggle All Numbers */}
          <button
            id="toggle-all-stats-btn"
            type="button"
            onClick={toggleAllCardsReveal}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all cursor-pointer shadow-2xs"
            title={areAllCardsRevealed ? 'Hide numbers on all cards' : 'Show numbers on all cards'}
          >
            {areAllCardsRevealed ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                <span>Hide All Numbers</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Reveal All Numbers</span>
              </>
            )}
          </button>

          {onNavigateToLedger && (
            <button
              type="button"
              onClick={onNavigateToLedger}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Active Student Ledger ({totalStudents})</span>
              <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {metricCards.map((card) => {
          const Icon = card.icon;
          const isVisible = isCardRevealed(card.key);
          const valueText = card.valueType === 'count'
            ? String(card.value)
            : formatCurrency(Number(card.value || 0), currencySymbol);
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => { if (!card.disabled) setSelectedMetricKey(card.key); }}
              disabled={card.disabled}
              className={`text-left rounded-2xl border p-4 shadow-xs transition-all ${card.disabled ? 'cursor-default' : 'hover:shadow-md hover:-translate-y-0.5 cursor-pointer'} ${metricToneClasses[card.tone] || metricToneClasses.slate}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider font-black opacity-70 truncate">
                    {card.title}
                  </p>
                  <p className="mt-1 text-xl sm:text-2xl font-black font-mono tracking-tight">
                    {isVisible ? valueText : '••••••'}
                  </p>
                </div>
                <span className="p-2 rounded-xl bg-white/70 dark:bg-slate-800 border border-white/70 dark:border-slate-700 shrink-0">
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <p className="mt-2 text-[11px] font-semibold opacity-75 truncate">
                {isVisible ? card.note : 'Click Reveal All Numbers to view'}
              </p>
            </button>
          );
        })}
      </div>

      {selectedMetric && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  {selectedMetric.title} Bifurcation
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Head-wise split from the current active student data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMetricKey(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {headBreakdownRows.map((row) => (
                  <div key={row.key} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-wide">{row.label}</span>
                      <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                        {formatCurrency(getMetricBreakdownValue(selectedMetric.key, row), currencySymbol)}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Committed: <strong>{formatCurrency(row.committed, currencySymbol)}</strong></span>
                      <span>Collected: <strong>{formatCurrency(row.collected, currencySymbol)}</strong></span>
                      <span>Total Due: <strong>{formatCurrency(row.due, currencySymbol)}</strong></span>
                      <span>Due Till Date: <strong>{formatCurrency(row.dueTillDate, currencySymbol)}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 p-3 flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider">Selected Card Total</span>
                <span className="text-lg font-black font-mono">
                  {selectedMetric.valueType === 'count'
                    ? String(selectedMetric.value)
                    : formatCurrency(Number(selectedMetric.value || 0), currencySymbol)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXACT 3 MAIN CARDS GRID */}
      <div className="hidden">

        {/* ============================================================ */}
        {/* CARD 1: SET 1 (Active Students, Actual School Fees, Committed School Fees, Concession, Committed Other Fees) */}
        {/* ============================================================ */}
        <div
          id="card-set-1"
          onClick={() => toggleCardReveal('set1')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-xs flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer select-none"
        >
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 mb-3">
              <div className="flex items-center gap-1.5">
                <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  SET 1: Enrollment & Fees
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => toggleCardReveal('set1', e)}
                className="p-1 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 hover:bg-blue-100 transition-colors"
                title={isCardRevealed('set1') ? 'Hide SET 1 stats' : 'Show SET 1 stats'}
              >
                {isCardRevealed('set1') ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* 5 Sub-Items */}
            <div className="space-y-2.5">
              {/* 1) Active Students */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2 border border-slate-100 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                  <span>1. Active Students</span>
                  <span className="text-[10px] text-slate-500">
                    Active Only: {isCardRevealed('set1') ? totalStudents : '••'}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <div className="text-base font-black text-slate-900 dark:text-white font-mono">
                    {isCardRevealed('set1') ? activeStudents : <span className="text-slate-400 font-normal text-sm">••••••</span>}
                  </div>
                </div>
              </div>

              {/* 2) Actual School Fees (Standard Class Fee Baseline) */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2 border border-slate-100 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                  <span>{hasStandardFeeBaseline ? '2. Actual School Fees' : '2. Standard Fee Baseline'}</span>
                  <span className="text-[10px] font-medium text-slate-500">{hasStandardFeeBaseline ? 'Standard Rate' : 'Not supplied'}</span>
                </div>
                <div className="text-base font-black text-slate-900 dark:text-white font-mono">
                  {isCardRevealed('set1') ? (
                    hasStandardFeeBaseline ? formatCurrency(actualStandardFeeSum, currencySymbol) : 'Not supplied'
                  ) : (
                    <span className="text-slate-400 font-normal text-sm">••••••</span>
                  )}
                </div>
              </div>

              {/* 3) Committed School Fees */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2 border border-slate-100 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                  <span>3. Committed School Fees</span>
                  <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">Agreed Fees</span>
                </div>
                <div className="text-base font-black text-blue-700 dark:text-blue-400 font-mono">
                  {isCardRevealed('set1') ? (
                    formatCurrency(totalCommittedRevenue, currencySymbol)
                  ) : (
                    <span className="text-blue-400/60 font-normal text-sm">••••••</span>
                  )}
                </div>
              </div>

              {/* 4) Concession */}
              <div className="bg-purple-50/70 dark:bg-purple-950/30 rounded-lg p-2 border border-purple-100 dark:border-purple-900/40">
                <div className="flex items-center justify-between text-[11px] font-semibold text-purple-800 dark:text-purple-300 mb-0.5">
                  <span>4. Concession</span>
                  <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300">
                    {isCardRevealed('set1') ? (hasStandardFeeBaseline ? `${concessionStudentsCount} stds` : 'Not supplied') : '••'}
                  </span>
                </div>
                <div className="text-base font-black text-purple-700 dark:text-purple-400 font-mono">
                  {isCardRevealed('set1') ? (
                    hasStandardFeeBaseline ? formatCurrency(totalConcessionGiven, currencySymbol) : 'Not supplied'
                  ) : (
                    <span className="text-purple-400/60 font-normal text-sm">••••••</span>
                  )}
                </div>
              </div>

              {/* 5) Committed Other Fees (Total + small font bifurcation of transport, old) */}
              <div className="bg-amber-50/70 dark:bg-amber-950/30 rounded-lg p-2 border border-amber-200/70 dark:border-amber-900/40">
                <div className="flex items-center justify-between text-[11px] font-semibold text-amber-900 dark:text-amber-300 mb-0.5">
                  <span>5. Committed Other Fees</span>
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">Transport & Old</span>
                </div>
                {(() => {
                  const transportCommitted = feeHeadMap.transport?.totalCommitted || 0;
                  const oldFeeCommitted = feeHeadMap.oldDue?.totalCommitted || 0;
                  const otherNonTuitionCommitted = headWiseBifurcation
                    .filter((h) => !h.headName.toLowerCase().includes('school') && !h.headName.toLowerCase().includes('tuition') && !h.headName.toLowerCase().includes('book') && !h.headName.toLowerCase().includes('dress'))
                    .reduce((sum, h) => sum + h.totalCommitted, 0);
                  const totalOtherFees = otherNonTuitionCommitted > 0 ? otherNonTuitionCommitted : (transportCommitted + oldFeeCommitted);

                  return (
                    <>
                      <div className="text-base font-black text-amber-800 dark:text-amber-300 font-mono">
                        {isCardRevealed('set1') ? (
                          formatCurrency(totalOtherFees, currencySymbol)
                        ) : (
                          <span className="text-amber-400/60 font-normal text-sm">••••••</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1 pt-1 border-t border-amber-200/60 dark:border-amber-900/40 text-[9.5px] font-mono text-slate-600 dark:text-slate-300 flex-wrap">
                        <span>
                          Transport: <strong className="text-slate-900 dark:text-slate-100">{isCardRevealed('set1') ? formatCurrency(transportCommitted, currencySymbol) : '••'}</strong>
                        </span>
                        <span className="text-slate-400">•</span>
                        <span>
                          Old Fees: <strong className="text-slate-900 dark:text-slate-100">{isCardRevealed('set1') ? formatCurrency(oldFeeCommitted, currencySymbol) : '••'}</strong>
                        </span>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================ */}
        {/* CARD 2: SET 2 (Total Collected with Old Fees, Total Due without books/dress) */}
        {/* ============================================================ */}
        <div
          id="card-set-2"
          onClick={() => toggleCardReveal('set2')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-xs flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer select-none"
        >
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 mb-3">
              <div className="flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  SET 2: Collections & Dues
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => toggleCardReveal('set2', e)}
                className="p-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition-colors"
                title={isCardRevealed('set2') ? 'Hide SET 2 stats' : 'Show SET 2 stats'}
              >
                {isCardRevealed('set2') ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* 2 Sub-Items with rich headwise breakdown */}
            <div className="space-y-3">
              {/* 1) Total Collected */}
              <div className="bg-emerald-50/80 dark:bg-emerald-950/40 rounded-lg p-2.5 border border-emerald-200 dark:border-emerald-900/60">
                <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800 dark:text-emerald-300 mb-0.5">
                  <span>1. Total Collected</span>
                  <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-emerald-200/70 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-200 font-mono">
                    {isCardRevealed('set2') ? `${collectionEfficiencyPercent}% Collected` : '••%'}
                  </span>
                </div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-400 font-mono tracking-tight mb-1.5">
                  {isCardRevealed('set2') ? (
                    formatCurrency(totalCollectedTillDate, currencySymbol)
                  ) : (
                    <span className="text-emerald-400/60 font-normal text-base">••••••••</span>
                  )}
                </div>

                {/* Detailed Fee Head Breakdown including Old Fees */}
                <div className="pt-1.5 border-t border-emerald-200/60 dark:border-emerald-900/40 grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] font-mono text-emerald-800 dark:text-emerald-300">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">School: </span>
                    <strong className="font-bold">{isCardRevealed('set2') && feeHeadMap.school ? formatCurrency(feeHeadMap.school.totalCollected, currencySymbol) : '••'}</strong>
                    {isCardRevealed('set2') && feeHeadMap.school && <span className="text-[9px] text-slate-500 ml-0.5">({feeHeadMap.school.collectionRate}%)</span>}
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Transport: </span>
                    <strong className="font-bold">{isCardRevealed('set2') && feeHeadMap.transport ? formatCurrency(feeHeadMap.transport.totalCollected, currencySymbol) : '••'}</strong>
                    {isCardRevealed('set2') && feeHeadMap.transport && <span className="text-[9px] text-slate-500 ml-0.5">({feeHeadMap.transport.collectionRate}%)</span>}
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Old Fees: </span>
                    <strong className="font-bold">{isCardRevealed('set2') ? (feeHeadMap.oldDue ? formatCurrency(feeHeadMap.oldDue.totalCollected, currencySymbol) : `${currencySymbol}0`) : '••'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Books : </span>
                    <strong className="font-bold">{isCardRevealed('set2') ? (feeHeadMap.books ? formatCurrency(feeHeadMap.books.totalCollected, currencySymbol) : `${currencySymbol}0`) : '••'}</strong>
                  </div>
                  {isCardRevealed('set2') && feeHeadMap.unmapped && feeHeadMap.unmapped.totalCollected > 0 && (
                    <div className="col-span-2 text-amber-700 dark:text-amber-300">
                      <span className="text-slate-500 dark:text-slate-400">Unmapped/Advance: </span>
                      <strong className="font-bold">{formatCurrency(feeHeadMap.unmapped.totalCollected, currencySymbol)}</strong>
                    </div>
                  )}
                </div>

                {/* Cash vs UPI Sub-bar */}
                <div className="mt-1.5 pt-1 border-t border-emerald-200/40 dark:border-emerald-900/30 flex items-center justify-between text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Cash: <strong className="text-slate-700 dark:text-slate-300">{isCardRevealed('set2') ? formatCurrency(totalCashCollected, currencySymbol) : '••'}</strong> ({allTimeCashPct}%)</span>
                  <span>UPI: <strong className="text-slate-700 dark:text-slate-300">{isCardRevealed('set2') ? formatCurrency(totalUpiCollected, currencySymbol) : '••'}</strong> ({allTimeUpiPct}%)</span>
                </div>
              </div>

              {/* 2) Total Due (Books & Dress removed as requested, Old Fees included) */}
              <div className="bg-rose-50/80 dark:bg-rose-950/40 rounded-lg p-2.5 border border-rose-200 dark:border-rose-900/60">
                <div className="flex items-center justify-between text-[11px] font-bold text-rose-800 dark:text-rose-300 mb-0.5">
                  <span>2. Total Due</span>
                  <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                    All Cycles
                  </span>
                </div>
                <div className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono tracking-tight mb-1.5">
                  {isCardRevealed('set2') ? (
                    formatCurrency(totalOverallDue, currencySymbol)
                  ) : (
                    <span className="text-rose-400/60 font-normal text-base">••••••••</span>
                  )}
                </div>

                {/* Due Breakdown without books/dress, showing School, Transport, Old Fees */}
                <div className="pt-1.5 border-t border-rose-200/60 dark:border-rose-900/40 grid grid-cols-3 gap-x-2 gap-y-1 text-[10px] font-mono text-rose-800 dark:text-rose-300">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">School Due: </span>
                    <strong className="font-bold">{isCardRevealed('set2') && feeHeadMap.school ? formatCurrency(feeHeadMap.school.totalBalanceDue, currencySymbol) : '••'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Transport Due: </span>
                    <strong className="font-bold">{isCardRevealed('set2') && feeHeadMap.transport ? formatCurrency(feeHeadMap.transport.totalBalanceDue, currencySymbol) : '••'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Old Fees Due: </span>
                    <strong className="font-bold">{isCardRevealed('set2') ? (feeHeadMap.oldDue ? formatCurrency(feeHeadMap.oldDue.totalBalanceDue, currencySymbol) : `${currencySymbol}0`) : '••'}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================ */}
        {/* CARD 3: SET 3 (Due Till Date, Today's Target / Run-Rate) */}
        {/* ============================================================ */}
        <div
          id="card-set-3"
          onClick={() => toggleCardReveal('set3')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-xs flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer select-none"
        >
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 mb-3">
              <div className="flex items-center gap-1.5">
                <Target className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  SET 3: Period Dues & Target
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => toggleCardReveal('set3', e)}
                className="p-1 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 hover:bg-amber-100 transition-colors"
                title={isCardRevealed('set3') ? 'Hide SET 3 stats' : 'Show SET 3 stats'}
              >
                {isCardRevealed('set3') ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* 2 Main Sub-Items */}
            <div className="space-y-2.5">
              {/* 1) Due Till Date */}
              <div className="bg-rose-50/70 dark:bg-rose-950/30 rounded-lg p-2.5 border border-rose-100 dark:border-rose-900/40">
                <div className="flex items-center justify-between text-[11px] font-semibold text-rose-800 dark:text-rose-300 mb-0.5">
                  <span>1. Due Till Date</span>
                  <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">Overdue Deficit</span>
                </div>
                <div className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono">
                  {isCardRevealed('set3') ? (
                    formatCurrency(totalOverdueDeficitTillDate, currencySymbol)
                  ) : (
                    <span className="text-rose-400/60 font-normal text-sm">••••••</span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                  <span>Payable Till Date:</span>
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {isCardRevealed('set3') ? formatCurrency(totalExpectedTillDate, currencySymbol) : '••'}
                  </strong>
                </div>
              </div>

              {/* 2) Today's collection target (Run-Rate Features) */}
              <div className="bg-slate-900 text-white rounded-lg p-2.5 border border-slate-800">
                <div className="flex items-center justify-between text-[11px] font-bold text-amber-300 mb-1">
                  <span className="flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    2. Today you must collect
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {dailyTargetRunRate.daysRemainingInCycle}d till {dailyTargetRunRate.collectionDeadline ? formatDateOnly(dailyTargetRunRate.collectionDeadline, 'short') : 'deadline'}
                  </span>
                </div>
                <div className="text-base font-black text-amber-300 font-mono tracking-tight">
                  {isCardRevealed('set3') ? (
                    <>
                      {formatCurrency(dailyTargetRunRate.targetDailyAmount, currencySymbol)}
                      <span className="text-[10px] font-normal text-slate-400">/day</span>
                    </>
                  ) : (
                    <span className="text-amber-400/60 font-normal text-sm">••••••</span>
                  )}
                </div>
                <div className="text-[10px] text-slate-300 mt-1.5 pt-1 border-t border-slate-800 flex items-center justify-between">
                  <span>Backlog: <strong>{isCardRevealed('set3') ? `${formatCurrency(dailyTargetRunRate.backlogGap, currencySymbol)} ÷ ${dailyTargetRunRate.daysRemainingInCycle} days` : '••'}</strong></span>
                  <span>Goal: <strong>{isCardRevealed('set3') ? `~${dailyTargetRunRate.suggestedStudentsPerDay} stds/d` : '••'}</strong></span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      {false && (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs space-y-3">
        {/* Row 1: Workflow Tiers & Class Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center flex-wrap gap-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mr-1">
              Workflow Tiers:
            </span>

            <button
              id="tab-all-actions"
              type="button"
              onClick={() => onSelectActionFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                selectedActionFilter === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              All Active ({activeStudents})
            </button>

            <button
              id="tab-id-card"
              type="button"
              onClick={() => onSelectActionFilter('ID_CARD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                selectedActionFilter === 'ID_CARD'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>ID Card ({actionTierCounts.idCardEligible})</span>
            </button>

            <button
              id="tab-permission-slips"
              type="button"
              onClick={() => onSelectActionFilter('PERMISSION_SLIP')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                selectedActionFilter === 'PERMISSION_SLIP'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Permission Slip ({actionTierCounts.onPermission})</span>
            </button>

            <button
              id="tab-action-required"
              type="button"
              onClick={() => onSelectActionFilter('ACTION_REQUIRED')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                selectedActionFilter === 'ACTION_REQUIRED'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Action ({actionTierCounts.actionRequired})</span>
            </button>
          </div>

          {/* Class Filter Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Class:</span>
            <select
              id="select-class-filter"
              value={selectedClassFilter}
              onChange={(e) => onSelectClassFilter(e.target.value)}
              className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold rounded-lg px-3 py-1.5 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
            >
              <option value="ALL">All Classes ({classList.length})</option>
              {sortClassList(classList).map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: 5-Color Fee Health Status Badges Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 mr-1">
            Status Breakdown:
          </span>

          {/* 1. Fully Cleared (Strong Green) */}
          <button
            id="filter-strong-green"
            type="button"
            onClick={() => onSelectStatusFilter(selectedStatusFilter === 'STRONG_GREEN' ? 'ALL' : 'STRONG_GREEN')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
              selectedStatusFilter === 'STRONG_GREEN'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>Cleared (0 Due): <strong>{categoryCounts.strongGreen}</strong></span>
          </button>

          {/* 2. Within Tolerance (Light Green) */}
          <button
            id="filter-light-green"
            type="button"
            onClick={() => onSelectStatusFilter(selectedStatusFilter === 'LIGHT_GREEN' ? 'ALL' : 'LIGHT_GREEN')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
              selectedStatusFilter === 'LIGHT_GREEN'
                ? 'bg-green-600 text-white border-green-600 shadow-xs'
                : 'bg-green-50 text-green-800 border-green-200 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-green-500"></span>
            <span>Within Tolerance: <strong>{categoryCounts.lightGreen}</strong></span>
          </button>

          {/* 3. Paid but Deficit (Light Yellow) */}
          <button
            id="filter-light-yellow"
            type="button"
            onClick={() => onSelectStatusFilter(selectedStatusFilter === 'LIGHT_YELLOW' ? 'ALL' : 'LIGHT_YELLOW')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
              selectedStatusFilter === 'LIGHT_YELLOW'
                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            <span>Partial Deficit: <strong>{categoryCounts.lightYellow}</strong></span>
          </button>

          {/* 4. Committed No Payment (Light Red) */}
          <button
            id="filter-light-red"
            type="button"
            onClick={() => onSelectStatusFilter(selectedStatusFilter === 'LIGHT_RED' ? 'ALL' : 'LIGHT_RED')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
              selectedStatusFilter === 'LIGHT_RED'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
            <span>Committed Unpaid: <strong>{categoryCounts.lightRed}</strong></span>
          </button>

          {/* 5. Uncommitted Fee (Strong Red) */}
          {categoryCounts.strongRed > 0 && (
            <button
              id="filter-strong-red"
              type="button"
              onClick={() => onSelectStatusFilter(selectedStatusFilter === 'STRONG_RED' ? 'ALL' : 'STRONG_RED')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
                selectedStatusFilter === 'STRONG_RED'
                  ? 'bg-red-700 text-white border-red-700 shadow-xs'
                  : 'bg-red-100 text-red-900 border-red-300 hover:bg-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-800'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-red-600"></span>
              <span>Fee Not Mapped: <strong>{categoryCounts.strongRed}</strong></span>
            </button>
          )}

          {selectedStatusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onSelectStatusFilter('ALL')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-bold ml-auto cursor-pointer"
            >
              Clear Filter
            </button>
          )}
        </div>

        {/* Dynamic Action: Jump to Ledger with active filter */}
        {(selectedStatusFilter !== 'ALL' || selectedActionFilter !== 'ALL' || selectedClassFilter !== 'ALL') && onNavigateToLedger && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs flex-wrap gap-2">
            <span className="text-slate-600 dark:text-slate-400">
              Filter Active: <strong className="text-slate-900 dark:text-white">
                {selectedActionFilter !== 'ALL' ? `Tier: ${selectedActionFilter} • ` : ''}
                {selectedStatusFilter !== 'ALL' ? `Status: ${selectedStatusFilter} • ` : ''}
                {selectedClassFilter !== 'ALL' ? `Class: ${selectedClassFilter}` : 'All Classes'}
              </strong>
            </span>
            <button
              type="button"
              onClick={onNavigateToLedger}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-all shadow-xs cursor-pointer"
            >
              <span>View Filtered Students in Ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
      )}

      {/* Month-wise Outstanding Matrix */}
      {monthWiseOutstandingAnalysis.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                <Table className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  Month-wise Outstanding Student Analysis
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Each student is counted once under their earliest outstanding month. December amounts include Annual Day Fees due 9 Dec and the school installment due 10 Dec.</p>
              </div>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              11 Months + Total
            </span>
          </div>

          <div className="overflow-x-auto">
            <table id="month-wise-outstanding-table" className="w-full min-w-[820px] text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-[10px] text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-slate-850">
                  <th className="py-2 px-3 font-bold">Month</th>
                  <th className="py-2 px-3 font-bold text-center">Students Due Count</th>
                  <th className="py-2 px-3 font-bold text-center">Action</th>
                  <th className="py-2 px-3 font-bold text-center">Permission</th>
                  <th className="py-2 px-3 font-bold text-center">ID Card</th>
                  <th className="py-2 px-3 font-bold text-right">Due Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {monthWiseOutstandingAnalysis.map((row, index) => {
                  const isTotalRow = row.key === 'TOTAL';
                  const totalTextClass = isTotalRow ? '!text-white dark:!text-slate-900' : '';
                  const monthTiers: MonthTierStudents = monthlyTierStudents[row.key] || { ACTION_REQUIRED: [], PERMISSION_SLIP: [], ID_CARD: [] };
                  const tierCount = (tier: ActionTier) => isTotalRow
                    ? Object.values(monthlyTierStudents).reduce((sum, bucket) => sum + bucket[tier].length, 0)
                    : monthTiers[tier].length;
                  const renderTierCount = (tier: ActionTier, colorClass: string) => {
                    const count = tierCount(tier);
                    if (isTotalRow) return <span>{count}</span>;
                    return <button
                      type="button"
                      disabled={count === 0}
                      aria-expanded={expandedMonthTier?.monthKey === row.key && expandedMonthTier.tier === tier}
                      aria-label={`Show ${count} ${tier === 'ACTION_REQUIRED' ? 'action' : tier === 'PERMISSION_SLIP' ? 'permission' : 'ID card'} students for ${row.rowLabel}`}
                      onClick={() => setExpandedMonthTier((current) => current?.monthKey === row.key && current.tier === tier ? null : { monthKey: row.key, tier })}
                      className={`rounded px-2 py-0.5 font-bold underline-offset-2 hover:underline disabled:cursor-default disabled:no-underline disabled:opacity-50 ${colorClass}`}
                    >{count}</button>;
                  };
                  const uniqueStudentCount = Object.values(monthTiers).reduce((sum, students) => sum + students.length, 0);
                  return (
                    <React.Fragment key={row.key}>
                      <tr
                        data-analysis-key={row.key}
                        className={isTotalRow ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-black' : 'hover:bg-slate-50 dark:hover:bg-slate-850/60 transition-colors'}
                      >
                        <td className={`py-2.5 px-3 font-bold text-slate-900 dark:text-white flex items-center gap-2 ${totalTextClass}`}>
                          {!isTotalRow && getHeadIcon(row.rowLabel)}
                          <span>{isTotalRow ? 'TOTAL' : `${index + 1}. ${row.rowLabel}`}</span>
                        </td>
                        <td className={`py-2.5 px-3 text-center font-bold text-slate-800 dark:text-slate-200 ${totalTextClass}`}>
                          {isTotalRow
                            ? MONTH_WISE_OUTSTANDING_ORDER.reduce((sum, month) => {
                              const bucket = monthlyTierStudents[month.key];
                              return sum + (bucket ? bucket.ACTION_REQUIRED.length + bucket.PERMISSION_SLIP.length + bucket.ID_CARD.length : 0);
                            }, 0)
                            : <button
                            type="button"
                            disabled={uniqueStudentCount === 0}
                            aria-expanded={expandedMonthTier?.monthKey === row.key && expandedMonthTier.tier === 'ALL'}
                            aria-label={`Show all ${uniqueStudentCount} unique students due for ${row.rowLabel}`}
                            onClick={() => setExpandedMonthTier((current) => current?.monthKey === row.key && current.tier === 'ALL' ? null : { monthKey: row.key, tier: 'ALL' })}
                            className="rounded px-2 py-0.5 font-bold underline-offset-2 hover:underline disabled:cursor-default disabled:no-underline disabled:opacity-50"
                          >{uniqueStudentCount}</button>}
                        </td>
                        <td className={`py-2.5 px-3 text-center font-bold ${totalTextClass}`}>{renderTierCount('ACTION_REQUIRED', isTotalRow ? '' : 'text-rose-700 dark:text-rose-300')}</td>
                        <td className={`py-2.5 px-3 text-center font-bold ${totalTextClass}`}>{renderTierCount('PERMISSION_SLIP', isTotalRow ? '' : 'text-indigo-700 dark:text-indigo-300')}</td>
                        <td className={`py-2.5 px-3 text-center font-bold ${totalTextClass}`}>{renderTierCount('ID_CARD', isTotalRow ? '' : 'text-emerald-700 dark:text-emerald-300')}</td>
                        <td className={`py-2.5 px-3 text-right font-bold text-rose-600 dark:text-rose-400 ${totalTextClass}`}>{formatCurrency(row.totalAmountToReceive, currencySymbol)}</td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {expandedMonthTier && (() => {
            const selectedMonth = monthWiseOutstandingAnalysis.find((month) => month.key === expandedMonthTier.monthKey);
            const monthTiers = monthlyTierStudents[expandedMonthTier.monthKey];
            const details = expandedMonthTier.tier === 'ALL'
              ? monthTiers ? Object.values(monthTiers).flat() : []
              : monthTiers?.[expandedMonthTier.tier] || [];
            if (!selectedMonth || details.length === 0) return null;
            const tierLabel = expandedMonthTier.tier === 'ALL' ? 'All Statuses' : expandedMonthTier.tier === 'ACTION_REQUIRED' ? 'Action' : expandedMonthTier.tier === 'PERMISSION_SLIP' ? 'Permission' : 'ID Card';
            return (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setExpandedMonthTier(null); }}>
                <section role="dialog" aria-modal="true" aria-labelledby="month-tier-dialog-title" className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                  <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                    <div className="min-w-0">
                      <h4 id="month-tier-dialog-title" className="text-sm font-bold text-slate-900 dark:text-white">{selectedMonth.rowLabel} · {tierLabel} ({details.length})</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Only an actual permission date is shown; Action and ID Card students have no permission date.</p>
                    </div>
                    <button type="button" onClick={() => setExpandedMonthTier(null)} aria-label="Close student list" className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
                  </header>
                  <div className="overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                        <tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Roll / Class</th><th className="px-3 py-2 text-right">Month Due</th><th className="px-3 py-2 whitespace-nowrap">Permission Till Date</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {details.slice().sort((a, b) => a.summary.student.name.localeCompare(b.summary.student.name)).map(({ summary, amount }) => {
                          const permissionDate = summary.student.permissionExpiresAt;
                          return <tr key={summary.student.id} className="text-slate-800 dark:text-slate-100">
                            <td className="px-3 py-1.5 font-semibold">{summary.student.name}</td>
                            <td className="px-3 py-1.5 whitespace-nowrap text-slate-500 dark:text-slate-400">#{summary.student.rollNo} · {summary.student.className}</td>
                            <td className="px-3 py-1.5 text-right font-mono font-bold text-rose-700 dark:text-rose-300">{formatCurrency(amount, currencySymbol)}</td>
                            <td className="px-3 py-1.5 whitespace-nowrap font-medium">{permissionDate ? formatDateOnly(permissionDate) : '—'}</td>
                          </tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                  <footer className="flex justify-end border-t border-slate-200 px-3 py-2 dark:border-slate-700">
                    <button type="button" onClick={() => { onSelectActionFilter(expandedMonthTier.tier); onNavigateToLedger?.(); setExpandedMonthTier(null); }} className="rounded bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700">Open this status in Ledger</button>
                  </footer>
                </section>
              </div>
            );
          })()}
        </div>
      )}

      {/* Payment Channel Analysis & Velocity */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Payment Modes Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                Payment Channel Distribution
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {totalTransactionsCount} Total Receipts
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Cash Collections</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {formatCurrency(totalCashCollected, currencySymbol)} ({allTimeCashPct}%)
                </span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-500 h-full rounded-full transition-all"
                  style={{ width: `${allTimeCashPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">UPI / Digital Collections</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {formatCurrency(totalUpiCollected, currencySymbol)} ({allTimeUpiPct}%)
                </span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-indigo-500 h-full rounded-full transition-all"
                  style={{ width: `${allTimeUpiPct}%` }}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>Avg Receipt Size:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {formatCurrency(averageReceiptAmount, currencySymbol)}
              </strong>
            </div>
          </div>
        </div>

        {/* Today's Velocity Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                Today's Receipt Activity
              </h3>
            </div>
            <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 font-bold">
              Real-time
            </span>
          </div>

          <div className="space-y-3">
            <div className="bg-slate-50 dark:bg-slate-850 rounded-xl p-3 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-500 block">Today's Total Received</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(todayCollection, currencySymbol)}
                </span>
              </div>
              <div className="text-right text-[11px] text-slate-500 space-y-0.5 font-mono">
                <div>Cash: <strong className="text-slate-800 dark:text-slate-200">{formatCurrency(todayCash, currencySymbol)}</strong></div>
                <div>UPI: <strong className="text-slate-800 dark:text-slate-200">{formatCurrency(todayUpi, currencySymbol)}</strong></div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span>Days Through Next Collection Deadline:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {dailyTargetRunRate.daysRemainingInCycle} days
              </strong>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Next Due / Collection Deadline:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {dailyTargetRunRate.nextDueDate ? formatDateOnly(dailyTargetRunRate.nextDueDate, 'short') : 'No upcoming due'} / {dailyTargetRunRate.collectionDeadline ? formatDateOnly(dailyTargetRunRate.collectionDeadline, 'short') : 'Today'}
              </strong>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Suggested Follow-ups:</span>
              <strong className="font-mono text-amber-600 dark:text-amber-400">
                ~{dailyTargetRunRate.suggestedStudentsPerDay} students/day
              </strong>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
