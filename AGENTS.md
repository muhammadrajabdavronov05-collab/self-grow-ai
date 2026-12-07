<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Questionnaire managers generate reports through `closeQuestionnaire`, which enforces completed-response minimums without a payment gate; this keeps assigned and self-service report access consistent.
- Legacy payment tables and status columns are deprecated and must not be used by application code, preserving historical records without restoring checkout.
- Internal question templates and their pack/question links are admin-only; direct question reads are scoped to owned or assigned questionnaires, and public-template links require an enabled parent. Public catalogue and anonymous share-token flows use their existing scoped server helpers so internal bank access is not required.
- Password recovery stays on the public `/reset-password` route and requires a verified PASSWORD_RECOVERY session; normal account password changes include the current password. Recovery authorization is transient and never stored persistently, preventing ordinary sessions from being treated as reset links.
