import { redirect } from 'next/navigation';
import { ROSTER_OT_REVIEW_ROUTES } from '@/types/overtime';

export default function OvertimeExtraShiftNormalPage() {
  redirect(ROSTER_OT_REVIEW_ROUTES.extra_duty);
}
