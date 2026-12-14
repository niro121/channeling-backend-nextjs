# Shift – what is logged

- **shift.started** – User starts a shift.
- **shift.paused** – User pauses an active shift.
- **shift.resumed** – User resumes a paused shift.
- **shift.ended** – User ends a shift (active or paused). Also logged per leftover shift closed when a later full-till handover is approved (`leftoverOnHandoverApproval` in metadata).
- **shift.ends_at_changed** – A user with Shifts → Edit permission changes a shift's end date and time (`endsAt`). Metadata holds `previousEndsAt`, `newEndsAt`, `reason`, `cashierUserId`, and `shiftStatus`. Entity is the `Shift`.
- **shift.leftover.ended_on_handover** – Summary log when leftover open shifts are ended because a later full-till handover was approved. Entity is the approved `ShiftHandover`.
