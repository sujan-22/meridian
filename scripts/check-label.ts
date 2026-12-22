/**
 * What a calendar block says, once its ticket has a chip of its own.
 *
 *     pnpm check:label
 *
 * The block drops the "Gardner 7644 -" lead because the chip already says
 * it. What matters is that nothing else the user typed ever goes missing.
 */
import { withoutTicketLead } from "../src/lib/parse-entry";

let failed = 0;

function check(label: string, actual: string, expected: string) {
    const ok = actual === expected;

    if (!ok) failed += 1;

    console.log(
        `${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : ` - got "${actual}"`}`,
    );
}

check(
    "the lead naming this ticket goes",
    withoutTicketLead("Gardner 7644 - Review feedback - fix PR", "7644"),
    "Review feedback - fix PR",
);

check(
    "an en dash separates as well as a hyphen",
    withoutTicketLead("CSBN 209 – Review ticket updates", "209"),
    "Review ticket updates",
);

check(
    "a ticket field padded with spaces still matches",
    withoutTicketLead("CSBN 209 - Review", " 209 "),
    "Review",
);

check(
    "a lead naming another ticket stays",
    withoutTicketLead("Gardner 7644 - Review feedback", "209"),
    "Gardner 7644 - Review feedback",
);

check(
    "no ticket, nothing removed",
    withoutTicketLead("Gardner 7644 - Review feedback", null),
    "Gardner 7644 - Review feedback",
);

check(
    "unticketed text is left whole",
    withoutTicketLead("Gardner Scrum", null),
    "Gardner Scrum",
);

check(
    "a lead that is only the ticket is kept when nothing would follow",
    withoutTicketLead("Gardner 7644", "7644"),
    "Gardner 7644",
);

check(
    "a ticket number later in the text is not a lead",
    withoutTicketLead("Review 7644 notes with Gardner - follow up", "7644"),
    "Review 7644 notes with Gardner - follow up",
);

check(
    "a hyphen inside a word is not a separator",
    withoutTicketLead("Sujan / Joel - 1-on-1", "1"),
    "Sujan / Joel - 1-on-1",
);

console.log(failed ? `\n${failed} FAILED` : "\nnothing typed goes missing");
process.exit(failed ? 1 : 0);
