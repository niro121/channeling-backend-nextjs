'use client';

import { Info } from 'lucide-react';
import { Card, CardContent } from '@archmage/ui';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';

export default function SectionDutyInstructions() {
  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardContent className="px-4 py-3">
        <Accordion defaultValue={['duty-procedure']}>
          <AccordionItem value="duty-procedure" className="border-none">
            <AccordionTrigger className="px-0 py-1 hover:no-underline">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 rounded-full bg-primary/10 p-1 text-primary">
                  <Info className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Duty Roster Procedure
                  </p>
                  <p className="text-xs text-muted-foreground">
                    List, Days, Weeks, and Months views of the same
                    RosterAllocation store as Shift Roster.
                  </p>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2">
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1. Load:</span>{' '}
                  Filter by Staff, Department, Unit, Designation, Staff Grade,
                  Date, Shift, or Roster, then click Load Duty Roster. The list
                  is the Shift Roster cells for that calendar date.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    2. Assign or edit:
                  </span>{' '}
                  Assign Staff creates a draft allocation for the selected
                  date. Edit updates shift, location, supervisor, and comments.
                  The conflict strip shows other duties that day (hard-block on
                  same shift type / day limit) and leave / weekly-off soft
                  signals before you save. Save still soft-warns with Continue
                  when needed. Attendance (Present / Late / Absent) can be set
                  here, or from Daily Attendance → Confirm to Duty Roster.
                </p>
                <p>
                  <span className="font-medium text-foreground">3. Swap:</span>{' '}
                  Both staff members must already have a duty that day. The
                  confirm step exchanges their shift types. The week grid shows
                  the same change.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    4. Replace:
                  </span>{' '}
                  Move a duty cell to another staff member who does not already
                  have an allocation on that date.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    5. Published dates:
                  </span>{' '}
                  When a duty or its Shift Roster period is published (or
                  amended), assign / swap / replace / edit / delete are locked.
                  Use Roster Amendments instead. Swap and Delete stay disabled
                  on locked rows; Edit opens read-only.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    6. Views:
                  </span>{' '}
                  <span className="font-medium text-foreground">List</span> is
                  the staff-grouped table for one date.{' '}
                  <span className="font-medium text-foreground">Days</span> /
                  <span className="font-medium text-foreground"> Weeks</span> /
                  <span className="font-medium text-foreground"> Months</span>{' '}
                  show cards; click a card to open duties in a dialog. Amber{' '}
                  <span className="font-medium text-foreground">Leave</span> /
                  Approved leave and rose{' '}
                  <span className="font-medium text-foreground">Holiday</span>{' '}
                  badges match Shift Roster (approved Leave Applications +
                  gazetted Holiday Calendar). Use Shift Roster for the staff ×
                  day planning grid.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
