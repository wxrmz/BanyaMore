import FinanceMapping from '@/components/finance/FinanceMapping';
import FinanceShell from '@/components/finance/FinanceShell';

export default function FinanceMappingPage() {
  return (
    <FinanceShell title="Сопоставление статей">
      <FinanceMapping />
    </FinanceShell>
  );
}
