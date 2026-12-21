import FinanceReport from '@/components/finance/FinanceReport';
import FinanceShell from '@/components/finance/FinanceShell';

export default function FinancePage() {
  return (
    <FinanceShell title="Финансовый отчёт">
      <FinanceReport />
    </FinanceShell>
  );
}
