from __future__ import annotations

from collections.abc import Mapping, Sequence
import dataclasses
import datetime as dt
from decimal import Decimal
from typing import Protocol

from personal_finance.contexts.financial.domain.bills import BillId, ScheduledBill
from personal_finance.contexts.financial.domain.budgets import Budget, BudgetId
from personal_finance.contexts.financial.domain.entities import Account, Transaction
from personal_finance.contexts.financial.domain.plan import MonthlyPlan
from personal_finance.contexts.financial.domain.value_objects import (
    AccountFingerprint,
    AccountId,
    TransferId,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class MerchantAttribution:
    """Who a movement was with, as Merchant already decided it.

    Plain strings, deliberately. The id and the category are another
    context's vocabulary: Financial groups by them and hands them on, and
    never reads meaning into either — importing Merchant's enum would give
    that context a veto over renaming its own members.
    """

    merchant_id: str
    display_name: str
    category: str
    # Whether Merchant still wants somebody to look at this grouping, so a
    # movement can say "attributed, but nobody has confirmed it".
    needs_review: bool


class UnknownMerchantCategoryError(Exception):
    """Raised when a movement names a category its owner does not have.

    Financial's own word for it. Which categories exist is Merchant's answer,
    but a refusal has to cross the port as something this context already
    knows about, or the protocol would be handing every caller a dependency on
    another context's exceptions.
    """


class MerchantLookup(Protocol):
    """Which merchants still exist, for a bill that names one.

    Apart from `MerchantDirectory` on purpose: only the bills need it, and a
    merchant merged into another is deleted, so a bill's stored id can go
    stale while every other use of the directory never holds an id at all.
    """

    def existing(
        self,
        *,
        user_id: UserId,
        merchant_ids: Sequence[str],
    ) -> frozenset[str]:
        """The ones among these that are still this user's merchants."""
        ...


class MerchantDirectory(Protocol):
    """Reads the counterparty text on a movement back as a merchant.

    Financial stores what the bank wrote, because that is the fact it was
    given and it must survive somebody regrouping their merchants later. The
    join to a canonical merchant is therefore made when the answer is read,
    which is also what makes a correction retroactive for free: renaming a
    merchant or moving a spelling changes every past movement's attribution
    at once, with nothing to re-process.
    """

    def attribute(
        self,
        *,
        user_id: UserId,
        counterparties: Sequence[str],
    ) -> Mapping[str, MerchantAttribution]:
        """Keyed by the exact counterparty text handed in.

        Absent from the mapping means no merchant owns that spelling yet —
        an ordinary answer while the sighting is still on merchant's queue,
        and a permanent one for a movement entered by hand under a name
        nothing else has ever seen.

        Must not raise for a counterparty it cannot resolve: an attribution
        is an enrichment, and a movement with none is still a movement.
        """
        ...

    def categories(self, *, user_id: UserId) -> frozenset[str]:
        """Every category value this user's movements can come back with.

        Financial reads none of them; it only needs the vocabulary to refuse a
        `category` filter that names nothing. Without it a typo answers 200
        with an empty page, which on a money screen is indistinguishable from
        "you spent nothing here".

        Per user because half of that vocabulary is theirs: the categories the
        app ships are the same for everybody, and the ones somebody wrote for
        themselves are not.
        """
        ...

    def classify(
        self,
        *,
        user_id: UserId,
        counterparty: str,
        category: str,
        occurred_at: PosixTime,
    ) -> MerchantAttribution | None:
        """File this counterparty text under this category, and say who it is.

        `occurred_at` is the movement's own time, not the moment of the call:
        a merchant this creates is first seen when the spending happened, so
        a purchase entered a month late does not read as a merchant discovered
        today.

        The answer to a movement entered by hand having no merchant at all.
        Nothing in the automatic path ever learns a name except from a bank
        email, so a purchase somebody typed in themselves stayed outside every
        breakdown by category however many times they entered it.

        Financial asks; Merchant decides what that means — whether a merchant
        is created, or an existing one refiled. None comes back when the text
        could never be a merchant in the first place, which is not a failure:
        the movement is recorded either way.

        Raises `UnknownMerchantCategoryError` when the category is not one of
        this user's.
        """
        ...


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class BalanceReversal:
    """How far one account's running total moves when movements are erased.

    Signed, and computed by `Account` before it is handed here, for the same
    reason `record`'s `balance_delta` is: what erasing an outgoing movement
    does to a credit card is not what it does to a savings account, and that
    rule belongs to the aggregate.

    `movements` is how many rows this account loses, so the tally beside the
    balance moves with it instead of drifting one count at a time.
    """

    account_id: AccountId
    delta: Decimal
    movements: int


class AccountRepository(Protocol):
    """Persistence port for `Account`.

    Every method takes the owner. `AccountFingerprint` carries no user of its
    own — unlike `MovementFingerprint`, which does — so two people at one bank
    whose cards end in the same four digits produce the same fingerprint. The
    scoping is what keeps their money apart, and an implementation that could
    answer without knowing whose data it is asked for would be one query away
    from putting one person's spending on another's balance.
    """

    def find(self, *, user_id: UserId, account_id: AccountId) -> Account | None:
        """Load one account, or None when this user has no such account."""
        ...

    def find_by_fingerprint(
        self,
        *,
        user_id: UserId,
        fingerprint: AccountFingerprint,
    ) -> Account | None:
        """Resolve a bank/instrument pair to the account that answers to it.

        The hot path: every parsed alert asks this, so an implementation must
        not scan. One account answers to several fingerprints — a checking
        account emails as a debit card for purchases and as an account number
        for transfers.
        """
        ...

    def list_by_user(self, user_id: UserId) -> Sequence[Account]:
        """Every account this user owns, for their own list and net worth."""
        ...

    def save(self, account: Account) -> None:
        """Store what the owner changed: name, closure, fingerprints.

        Must not write the balance. That number is moved by the ledger's
        atomic add, and writing back a value read moments earlier would
        discard any movement that landed in between — leaving a ledger row on
        record whose effect vanished, with nothing to trigger a repair. A
        rename must not be able to lose an expense.
        """
        ...

    def unlink_fingerprint(
        self,
        account: Account,
        fingerprint: AccountFingerprint,
    ) -> None:
        """Store an account that stopped answering to one of its keys.

        Its own method rather than a `save`, because a fingerprint is stored
        twice: on the account, and as the entry `find_by_fingerprint` reads.
        `save` only ever adds the second one — it cannot know which key went
        missing — so a plain save would leave the entry behind, still routing
        every new alert to an account that no longer claims it.

        Both halves have to land together for the same reason. Left with the
        entry alone, the account would take movements it does not match; left
        with the account alone, the key would be free for another account to
        claim while this one still refuses it.
        """
        ...

    def overwrite_balance(self, account: Account) -> None:
        """Store a balance that was recomputed from the ledger.

        The repair path, and the only writer of that number besides the
        ledger's own atomic add.
        """
        ...

    def restate_balance(self, account: Account) -> None:
        """Store a balance its owner stated, with the opening balance behind it.

        One write, not `save` followed by `overwrite_balance`: those own
        different halves of the same sum, and a crash between them would
        leave an opening balance that does not explain the balance beside
        it, with no replay scheduled to notice.
        """
        ...

    def add(self, account: Account) -> bool:
        """Create an account and the fingerprints it answers to, or lose.

        Returns False when something already holds that identity — two
        workers can be opening the same account from the same redelivered
        alert at the same moment, and only one of them may win. The loser
        re-reads and uses the account that won rather than creating a second
        one holding half the movements.
        """
        ...


class TransactionLedger(Protocol):
    """Persistence port for `Transaction`, and the balance it moves.

    The ledger is the authority; a balance is a running total of what is
    written here. That is why this is one method and not two: the row and the
    balance change it causes have to land together, or a balance moves with
    nothing behind it to explain or repair it.
    """

    def record(
        self,
        *,
        transaction: Transaction,
        balance_delta: Decimal | None,
    ) -> bool:
        """Write the ledger row and its balance change in one atomic write.

        Returns False when the row already existed, which is how a redelivery
        is recognised: the movement's identity is derived from its content, so
        the same alert read twice writes the same key. Nothing is applied on
        that path — not the row, not the balance.

        `balance_delta` is how far the account's running total moves, signed:
        what an outgoing movement does to a credit card is not what it does to
        a savings account, and that rule belongs to `Account`, which has
        already applied it by the time this is called. It must be None exactly
        when the transaction is unassigned, and set otherwise.
        """
        ...

    def save(self, transaction: Transaction) -> None:
        """Replace a movement that already exists.

        For corrections and for moving a movement between accounts. Never
        moves a balance by itself — `record` owns the atomic write that does,
        and a balance touched here would be one with no row behind it.
        """
        ...

    def remove(
        self,
        transactions: Sequence[Transaction],
        *,
        reversals: Sequence[BalanceReversal],
    ) -> None:
        """Erase these rows and unwind the balances they moved, in one write.

        The mirror of `record`, and one method for the same reason: a balance
        may not move without the ledger agreeing in the same instant. Split in
        two, an erasure that failed between them would leave an account
        carrying a movement that is no longer there, with nothing left to
        replay and no way for the caller to retry — the row it would need is
        already gone.

        A sequence of movements because the two sides of a transfer state a
        single fact: erasing one and failing on the other would leave a row
        claiming money moved to a movement that no longer exists. They belong
        to the same user, so an implementation can hold them in one write.

        `reversals` names one entry per account losing rows, never an account
        that is not there any more — an erasure must not be refused because
        the account a movement used to sit on has since gone.
        """
        ...

    def find(self, *, user_id: UserId, transaction_id: str) -> Transaction | None:
        """Load one movement, for reading a balance back to its rows."""
        ...

    def list_unassigned_matching(
        self,
        *,
        user_id: UserId,
        fingerprint: AccountFingerprint,
    ) -> Sequence[Transaction]:
        """Every movement waiting for the account that answers to this key.

        What makes declaring an account retroactive: the alerts that arrived
        before it existed are still here, and they belong to it.
        """
        ...

    def list_movements(
        self,
        *,
        user_id: UserId,
        account_id: AccountId,
    ) -> Sequence[Transaction]:
        """Every movement on one account, oldest first.

        What `Account.rebuild` replays when a running total is suspected of
        having drifted from the rows behind it.
        """
        ...

    def list_unassigned(self, user_id: UserId) -> Sequence[Transaction]:
        """Movements no account answered for, for the user to place by hand."""
        ...

    def list_all(self, user_id: UserId) -> Sequence[Transaction]:
        """Everything this user has, assigned or not.

        The whole point for somebody who declared no accounts: what came in
        and what went out is a complete answer on its own.
        """
        ...


class TransferDeclarations(Protocol):
    """The writes behind declaring a transfer after the fact, and undoing it.

    Apart from `TransactionLedger` rather than two more methods on it: the
    ledger has a stand-in in every test that records a movement, and none of
    them has any business learning this. Production passes the same object
    for both.

    Each method is one write, for the reason `record` is: a movement marked
    as a transfer while the side written for it failed to land would stop
    counting as spending with nothing lowering the debt it paid.
    """

    def declare(
        self,
        *,
        reclassified: Sequence[Transaction],
        written: Transaction | None,
        balance_delta: Decimal | None,
    ) -> bool:
        """Mark these movements as transfer sides, and write the new one.

        Each reclassified movement already carries its marker; the store only
        takes it if the row still carries none. `written`, when present, is
        stored like `record` stores a row, moving its account by
        `balance_delta`. False when a condition refused any row — nothing
        was applied.
        """
        ...

    def undeclare(
        self,
        *,
        restored: Sequence[Transaction],
        transfer_id: TransferId,
        erased: Transaction | None,
        reversal: BalanceReversal | None,
    ) -> bool:
        """Clear the marker on these movements, and erase the written side.

        A row loses its marker only while it still belongs to `transfer_id`.
        `erased` goes the way `remove` takes a row, with its account unwound
        by `reversal`. False when a condition refused any row — nothing was
        applied.
        """
        ...


class TransferPairs(Protocol):
    """The write behind a transfer entered between two of the owner's accounts.

    Apart from `TransactionLedger` for the reason `TransferDeclarations` is.
    One write for both sides: the savings falling while the card's debt does
    not is the exact state this exists to stop producing.
    """

    def record_pair(
        self,
        *,
        source: Transaction,
        destination: Transaction,
        source_delta: Decimal,
        destination_delta: Decimal,
    ) -> bool:
        """Write both rows and move both balances, atomically.

        False when either row already existed — a double submit, since both
        ids come from content. Nothing is applied on that path.
        """
        ...


class ScheduledBillRepository(Protocol):
    """Persistence port for `ScheduledBill`.

    Every method takes the owner, for the reason `AccountRepository` gives:
    an implementation that could answer without knowing whose data it is
    asked for would be one query away from showing somebody another person's
    commitments.

    There is no `find_by_*` beyond the id. A bill is read by its owner from a
    list of a handful of rows — nobody has two hundred subscriptions — so the
    listing is the hot path and there is nothing here to index.
    """

    def find(self, *, user_id: UserId, bill_id: BillId) -> ScheduledBill | None:
        """Load one bill, or None when this user has no such bill."""
        ...

    def list_by_user(self, user_id: UserId) -> Sequence[ScheduledBill]:
        """Every bill this user declared, paused ones included.

        Paused ones too: they predict nothing, but they are still the record
        of what a cancelled subscription used to cost, and a list that hid
        them would offer no way to bring one back.
        """
        ...

    def save(self, bill: ScheduledBill) -> None:
        """Store a bill, new or amended. A plain put of the whole row."""
        ...

    def store_link(
        self,
        bill: ScheduledBill,
        period: dt.date,
        *,
        dropped: frozenset[dt.date] = frozenset(),
    ) -> bool:
        """Store what `bill` now says about one period's link, and nothing else.

        `dropped` is what `ScheduledBill.link` pushed out of the bounded map,
        removed in the same write so the stored map stays bounded too.

        Not `save`: the financial worker links as movements land, in parallel
        with itself and with somebody editing the bill on screen, and a whole
        row written back from a copy read a moment earlier would erase
        whatever the other writer just did. So only this period's entry is
        written — with the skip it takes back — and conditionally: False
        when the bill is gone, or when that period already names a *different*
        movement, which is somebody else having answered first.
        """
        ...

    def remove(self, *, user_id: UserId, bill_id: BillId) -> bool:
        """Forget a bill. False when there was nothing to forget.

        Deleting is right here, where closing an account would be wrong: a
        closed account still explains movements that are in the ledger, and a
        deleted bill explains nothing, because it never wrote anything. What
        it *did* write, once confirming exists, are ordinary movements that
        stand on their own.
        """
        ...


class MonthlyPlanRepository(Protocol):
    """Persistence port for `MonthlyPlan`.

    No id anywhere, and that is the shape of the thing rather than an
    omission: nobody has two plans, so the owner *is* the identity. There is
    nothing to list and nothing to page, and no key a caller could guess their
    way into.
    """

    def find(self, *, user_id: UserId) -> MonthlyPlan | None:
        """This user's plan, or None when they have not declared one.

        None is a real answer the whole way up: the screen shows no card
        rather than a zero, because a zero reads as "nothing left to spend".
        """
        ...

    def save(self, plan: MonthlyPlan) -> None:
        """Store a plan, new or restated.

        A plain put, like a bill: nothing else writes this row and none of its
        fields is a running total, so there is no half of the record a write
        could quietly discard.
        """
        ...

    def remove(self, *, user_id: UserId) -> bool:
        """Forget the plan. False when there was nothing to forget."""
        ...


class BudgetRepository(Protocol):
    """Persistence port for `Budget`.

    Keyed by a generated id, which reverses what this port used to say. A
    budget's identity used to *be* its category and its month, on the argument
    that two caps on the same pair are one cap declared twice — an argument
    that only held while a cap watched exactly one category. Scopes overlap on
    purpose now, so two budgets over restaurants are two budgets.

    `list_for_user` replaces `list_for_month` because of the same change. A
    month can no longer be a key: a budget names a scope, and which months it
    governs is a field on it rather than a segment of where it is stored.
    Somebody's budgets are a handful of rows — the screen reads them all and
    the domain decides which ones the month concerns.
    """

    def list_for_user(self, *, user_id: UserId) -> Sequence[Budget]:
        """Every budget this person declared, whichever month it governs.

        Unfiltered on purpose. Which of them a month concerns is
        `Budget.governs`, applied above this line — a repository that already
        resolved it could not tell a screen that the ceiling it is showing is
        this month's exception rather than the usual one.
        """
        ...

    def get(self, *, user_id: UserId, budget_id: BudgetId) -> Budget | None:
        """One budget, or None. Scoped to its owner and never to the id alone:
        a uuid is something somebody could paste, and loading by id would let
        one person amend another's ceiling."""
        ...

    def save(self, budget: Budget) -> None:
        """Store a budget, new or restated.

        A plain put, like a bill and like the plan: nothing else writes these
        rows and none of their fields is a running total, so there is no half
        of the record a write could quietly discard. What is spent against the
        budget is not here at all — it is read off the ledger.
        """
        ...

    def remove(self, *, user_id: UserId, budget_id: BudgetId) -> bool:
        """Forget a budget. False when there was nothing to forget.

        Deleting is right here for the reason it is right on a bill: a budget
        never wrote anything, so there is nothing left behind to explain.
        """
        ...


class ChargeLookup(Protocol):
    """Which of a handful of named movements the ledger already holds.

    Narrow like `AccountLookup`, and for the same reason: reading a bill's
    charges is a question about what exists, and a use case that had the whole
    `TransactionLedger` to ask it with would be one typo away from recording
    or erasing money it has no business touching. `DynamoDBTransactionLedger`
    satisfies both, so nothing extra is wired up.

    This is the whole of how "paid" is answered. A confirmed charge's id comes
    from its bill and its period, so the row *is* the record — there is no
    second copy anywhere, and none to fall out of step when somebody deletes
    the movement.
    """

    def find_many(
        self,
        *,
        user_id: UserId,
        movement_ids: Sequence[str],
    ) -> Mapping[str, Transaction]:
        """The movements among these ids that exist, keyed by id.

        Absent from the mapping means no such row, which is the ordinary
        answer for a charge nobody has confirmed. One call rather than one per
        id: a month of bills is tens of ids, and asking for them one at a time
        would put a round trip per charge behind a screen somebody opens to
        read two numbers.
        """
        ...


class MovementHistory(Protocol):
    """Everything one user has, for reading rather than for writing.

    Narrow like `ChargeLookup` and `AccountLookup`, and for the same reason:
    the detector's whole job is to look at the past and propose, so handing it
    the full `TransactionLedger` would put `record` and `remove` within reach
    of a heuristic. `DynamoDBTransactionLedger` satisfies this already, so
    nothing extra is wired up.
    """

    def list_all(self, user_id: UserId) -> Sequence[Transaction]:
        """Every movement this user has, assigned or not, in no order."""
        ...


class AccountLookup(Protocol):
    """The two questions bills ask about accounts, and nothing more.

    Deliberately narrower than `AccountRepository`, which `DynamoDBAccount\
Repository` satisfies anyway. Declaring the wide one here would let a use case
    that has no business moving money reach `restate_balance` and
    `overwrite_balance` — and would make every test of it build a fake that
    can rewrite balances in order to ask whether an account exists.
    """

    def find(self, *, user_id: UserId, account_id: AccountId) -> Account | None:
        """Whether this id names an account of this user's, for a bill to
        point at."""
        ...

    def list_by_user(self, user_id: UserId) -> Sequence[Account]:
        """Every account, so a listing can tell which bills are frozen without
        asking once per bill."""
        ...


class ErasedUsers(Protocol):
    """Who deleted their account, remembered for good.

    Deleting the rows is not enough: a message already in a queue carries the
    whole fact and would write it back, and one moved out of a dead-letter
    queue can arrive at any time. So the record never expires.
    """

    def add(self, user_id: UserId, *, now: PosixTime) -> None:
        """Remember somebody. Adding them twice keeps the first date."""
        ...

    def includes(self, user_id: UserId) -> bool:
        """Read consistently: the answer decides whether something is written."""
        ...


class UserData(Protocol):
    """Everything this context holds about one person."""

    def erase(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        """Delete all of it but the `ErasedUsers` record.

        Whether nothing is left; False when the deadline came first.
        """
        ...
