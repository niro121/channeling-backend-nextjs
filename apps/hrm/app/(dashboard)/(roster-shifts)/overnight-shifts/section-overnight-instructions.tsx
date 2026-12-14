'use client';

import { Info } from 'lucide-react';
import { Card, CardContent } from '@archmage/ui';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';

export default function SectionOvernightInstructions() {
  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardContent className="px-4 py-3">
        <Accordion defaultValue={['overnight-procedure']}>
          <AccordionItem value="overnight-procedure" className="border-none">
            <AccordionTrigger className="px-0 py-1 hover:no-underline">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 rounded-full bg-primary/10 p-1 text-primary">
                  <Info className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Overnight Shifts Procedure
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Cross-midnight allocations with day-split hours. Published
                    cells change via Roster Amendments.
                  </p>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2">
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1. Add / Edit:</span>{' '}
                  Header Add or row Edit opens the overnight form. Times come
                  from the Shift Type. Auto Split fills Day 1 / Day 2 at
                  midnight. Conflict strip hard-blocks same shift type / day
                  limit; leave and weekly-off soft warn + Continue on save.
                  Published / Amended rows are read-only — use Roster
                  Amendments.
                </p>
                <p>
                  <span className="font-medium text-foreground">2. Browse:</span>{' '}
                  Filters include Department / Unit (masters + legacy),
                  Designation / Staff Grade, Shift Type, Allocation, and
                  status. Amber Approved leave and rose Holiday badges under
                  Shift Start match Night / Duty browse hints.
                </p>
                <p>
                  <span className="font-medium text-foreground">3. Splits:</span>{' '}
                  Recalculate Splits rewrites day-split hours for overnight
                  rows. Attendance Date follows the Allocation setting (start /
                  end / split). Send to Payroll is a flag only in v1.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
