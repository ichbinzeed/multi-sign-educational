;; Owner
(define-constant contract-owner tx-sender)

;; Errors
(define-constant err-owner-only (err u100))
(define-constant err-already-locked (err u101))
(define-constant err-more-votes-than-members-required (err u102))
(define-constant err-not-a-member (err u103))
(define-constant err-votes-required-not-met (err u104))
(define-constant err-no-contracts (err u105))

;; Variables
(define-data-var members (list 100 principal) (list))
(define-data-var votes-required uint u1)
(define-map votes
    principal
    principal
)
;; member -> recipient

(define-public (start
        (new-members (list 100 principal))
        (new-votes-required uint)
    )
    (begin
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (asserts! (is-eq (len (var-get members)) u0) err-already-locked)
        (asserts! (>= (len new-members) new-votes-required)
            err-more-votes-than-members-required
        )
        (var-set members new-members)
        (var-set votes-required new-votes-required)
        (ok true)
    )
)

(define-public (vote (recipient principal))
    (begin
        (asserts! (is-eq tx-sender contract-caller) err-no-contracts)
        (asserts! (is-some (index-of (var-get members) tx-sender))
            err-not-a-member
        )
        (ok (map-set votes tx-sender recipient))
    )
)

(define-public (unvote)
    (begin
        (asserts! (is-eq tx-sender contract-caller) err-no-contracts)
        (asserts! (is-some (index-of (var-get members) tx-sender))
            err-not-a-member
        )
        (ok (map-delete votes tx-sender))
    )
)

(define-read-only (get-vote (member principal))
    (map-get? votes member)
)

(define-private (tally
        (member principal)
        (accumulator uint)
    )
    (if (is-eq (get-vote member) (some tx-sender))
        (+ accumulator u1)
        accumulator
    )
)

(define-read-only (tally-votes)
    (fold tally (var-get members) u0)
)

(define-public (withdraw)
    (let ((recipient tx-sender))
        (asserts! (is-eq tx-sender contract-caller) err-no-contracts)
        (asserts! (>= (tally-votes) (var-get votes-required))
            err-votes-required-not-met
        )
        (try! (as-contract (stx-transfer? (stx-get-balance tx-sender) tx-sender recipient)))
        (ok true)
    )
)

(define-public (deposit (amount uint))
    (stx-transfer? amount tx-sender (as-contract tx-sender))
)
