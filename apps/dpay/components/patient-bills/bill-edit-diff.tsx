import { formatBillEditValue } from '@/lib/patient-bills/edit-request';
import {
  BILL_EDIT_FIELD_LABELS,
  type BillEditField,
  type BillEditValues,
} from '@/types/patient-bill-edit-request';

type BillEditDiffProps = {
  changedFields: BillEditField[];
  previousValues: BillEditValues;
  proposedValues: BillEditValues;
};

/** Before / after table for the fields an edit request changes. */
export function BillEditDiff({ changedFields, previousValues, proposedValues }: BillEditDiffProps) {
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Field</th>
            <th className="px-3 py-2 font-medium">Current</th>
            <th className="px-3 py-2 font-medium">Requested</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {changedFields.map((field) => (
            <tr key={field} className="align-top">
              <td className="px-3 py-2 font-medium">{BILL_EDIT_FIELD_LABELS[field]}</td>
              <td className="px-3 py-2 text-muted-foreground whitespace-pre-wrap break-words">
                {formatBillEditValue(field, previousValues[field])}
              </td>
              <td className="px-3 py-2 font-medium text-foreground whitespace-pre-wrap break-words">
                {formatBillEditValue(field, proposedValues[field])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
