import { Award, CheckCircle2, Clock, Users } from 'lucide-react';
import type { ConfirmationReviewSummary } from '@/types/performance';
import PerformanceStatCards from '../_components/performance-stat-cards';

type SectionSummaryProps = {
  summary: ConfirmationReviewSummary;
};

export default function SectionSummary({ summary }: SectionSummaryProps) {
  return (
    <PerformanceStatCards
      items={[
        {
          label: 'Confirmation Reviews Due',
          value: summary.confirmationReviewsDue,
          icon: <Users className="h-4 w-4 text-emerald-700" />,
          iconWrapClass: 'bg-emerald-50'
        },
        {
          label: 'Pending Reviews',
          value: summary.pendingReviews,
          icon: <Clock className="h-4 w-4 text-emerald-700" />,
          iconWrapClass: 'bg-emerald-50'
        },
        {
          label: 'Pending Approval',
          value: summary.pendingApproval,
          icon: <Award className="h-4 w-4 text-amber-700" />,
          iconWrapClass: 'bg-amber-50'
        },
        {
          label: 'Confirmed Staff',
          value: summary.confirmedStaff,
          icon: <CheckCircle2 className="h-4 w-4 text-emerald-700" />,
          iconWrapClass: 'bg-emerald-50'
        }
      ]}
    />
  );
}
