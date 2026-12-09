'use client';

import { Info } from 'lucide-react';
import { Card, CardContent } from '@archmage/ui';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';

export default function SectionNightInstructions() {
  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardContent className="px-4 py-3">
        <Accordion defaultValue={['night-procedure']}>
          <AccordionItem value="night-procedure" className="border-none">
            <AccordionTrigger className="px-0 py-1 hover:no-underline">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 rounded-full bg-primary/10 p-1 text-primary">
                  <Info className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Night Shifts Procedure
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Night-flagged allocations from the same RosterAllocation
                    store. Published cells change via Roster Amendments.
                  </p>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2">
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1. Add / Edit:</span>{' '}
                  Header Add or row Edit opens the night form. Conflict strip
                  hard-blocks same shift type / day limit; leave and weekly-off
                  soft warn + Continue on save. Published / Amended rows are
                  read-only here — use Roster Amendments.
                </p>
                <p>
                  <span className="font-medium text-foreground">2. Browse:</span>{' '}
                  Filters include Department / Unit (masters + legacy names),
                  Designation / Staff Grade, Shift Type, and status. Amber
                  Approved leave and rose Holiday badges on the register match
                  Duty / Amendments browse hints.
                </p>
                <p>
                  <span className="font-medium text-foreground">3. Policy:</span>{' '}
                  Consecutive nights above the limit show a red badge. Send to
                  Payroll sets the Payroll Ready flag only (no payroll post in
                  v1). Place / department changes go through Duty Roster or an
                  amendment.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
