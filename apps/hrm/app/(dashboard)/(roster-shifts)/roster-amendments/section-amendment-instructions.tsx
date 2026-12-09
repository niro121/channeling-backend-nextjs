'use client';

import { Info } from 'lucide-react';
import { Card, CardContent } from '@archmage/ui';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';

export default function SectionAmendmentInstructions() {
  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardContent className="px-4 py-3">
        <Accordion defaultValue={['amendment-procedure']}>
          <AccordionItem value="amendment-procedure" className="border-none">
            <AccordionTrigger className="px-0 py-1 hover:no-underline">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 rounded-full bg-primary/10 p-1 text-primary">
                  <Info className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Roster Amendments Procedure
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Only path to change a published duty cell. Approve applies;
                    Reject leaves the roster unchanged.
                  </p>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2">
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1. Create:</span>{' '}
                  New Amendment chooses a type (Shift Change, Swap, Replacement,
                  Cancellation, Location, Extra Duty). Pick the published duty,
                  set the change, and give a reason. Conflict strip hard-blocks
                  Shift Change / Extra Duty / Replacement / Swap when the
                  incoming duty clashes; Cancellation shows remaining duties
                  only. Leave / weekly-off soft warn + Continue applies on save.
                </p>
                <p>
                  <span className="font-medium text-foreground">2. Approve:</span>{' '}
                  Select draft / pending rows, then Approve. The live cell
                  updates immediately on Shift Roster and Duty Roster. Soft warn
                  + Continue still applies when leave / weekly off overlaps.
                </p>
                <p>
                  <span className="font-medium text-foreground">3. Reject:</span>{' '}
                  Select draft / pending rows, then Reject. Remarks are
                  required for audit. The published cell is not changed.
                </p>
                <p>
                  <span className="font-medium text-foreground">4. Browse:</span>{' '}
                  Filters include Department / Unit / Designation / Staff Grade.
                  Amber Approved leave and rose Holiday badges on the register
                  match Duty / Shift Roster browse hints.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
