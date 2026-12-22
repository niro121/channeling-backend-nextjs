'use client';

import { Info } from 'lucide-react';
import { Card, CardContent } from '@archmage/ui';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';

export default function SectionHolidayInstructions() {
  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardContent className="px-4 py-3">
        <Accordion defaultValue={['holiday-procedure']}>
          <AccordionItem value="holiday-procedure" className="border-none">
            <AccordionTrigger className="px-0 py-1 hover:no-underline">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 rounded-full bg-primary/10 p-1 text-primary">
                  <Info className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Public Holiday Shifts Procedure
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Duties on Holiday Calendar dates. Published cells change via
                    Roster Amendments.
                  </p>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2">
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1. Add / Bulk:</span>{' '}
                  Header Add or Bulk Assign creates holiday-eligible duties.
                  Holiday selection fills type and duty date. Conflict strip
                  hard-blocks same shift type / day limit; leave and weekly-off
                  soft warn + Continue on save. Published / Amended rows are
                  read-only — use Roster Amendments.
                </p>
                <p>
                  <span className="font-medium text-foreground">2. Browse:</span>{' '}
                  Filters include Holiday / Type, Department / Unit (masters +
                  legacy), Designation / Staff Grade, Pay Rate, and status.
                  Amber Approved leave under Duty Date shows leave overlap
                  browse hints.
                </p>
                <p>
                  <span className="font-medium text-foreground">3. Lieu / Payroll:</span>{' '}
                  Grant Lieu Leave on Approved / published / amended posts +1
                  day to the Leave Lieu bank for that calendar year. Send to
                  Payroll is a flag only in v1.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
