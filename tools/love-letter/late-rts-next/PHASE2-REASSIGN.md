# Phase 2 (design only, not built): dispatcher-confirmed driver swaps in Cortex

Clifford asked whether the tool could reassign routes in Amazon Logistics (Cortex). Phase 1 only **suggests** swaps. Nothing in this build writes to Amazon.

## Feasibility
- **No API.** Amazon gives DSPs no data connection. Cortex requests are signed per browser session, so a server or portal page can't make changes. Third-party DSP tools say the same, and they only read Cortex from a signed-in browser.
- **Possible path: the Cortex screen itself.** Assignments can be changed in Cortex before the routes leave (the "Edit Route Assignments" page Lucy saw earlier, with route-type headers and hours). Lucy's signed-in browser could do the same clicks a dispatcher does.
- **Pre-loadout swaps are the realistic scope.** After a driver starts a route, moving stops is a rescue done on the road (Flex app / station). That's not a Cortex reassignment, so phase 2 wouldn't try it.
- **Risks to weigh:**
  - Amazon's terms for automated use of Cortex (an open item from the handoff).
  - Van size and service-type compliance: a swap must keep each route on the right van type. Phase 1 swaps already require the same service type and block length.
  - A wrong click changes a live board.

## Proposed design (if Clifford approves after the terms review)
1. In the portal, a dispatcher presses **"Ask Lucy to apply"** on a suggested swap. Nothing happens yet.
2. Lucy re-reads Cortex. If either route has departed, or either assignment changed since the suggestion, she stops and says so.
3. A second confirmation shows the exact change ("CX921: A → B, CX925: B → A"). Only a dispatcher's press continues.
4. Lucy makes the change on the Cortex assignment page, one swap at a time. She takes before and after screenshots, then reads Cortex back to verify.
5. Every step is logged (who confirmed, when, before/after) in the private Late RTS sheet. Failures are reported and never retried on their own.
6. The first week runs supervised, with Clifford watching. A kill switch in the routine (a flag Lucy checks before any Cortex click) turns it off.

## Needed before building
- Clifford's decision after reviewing Amazon's DSP/Cortex terms on automation.
- A live read-only walk-through of the assignment page: where swaps are made, what it confirms, and whether there's an undo.
- Which dispatchers may confirm.
