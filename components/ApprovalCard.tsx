// Structured inline Approval Card component (`Send` / `Edit` / `Skip` / `Cancel`).

import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "../bots.module.css";
import type { ApprovalDecision } from "../domain.ts";
import { messages } from "../messages.ts";
import type { ApprovalCardItem } from "./types.ts";

export interface ApprovalCardProps {
	readonly card: ApprovalCardItem;
	readonly canApprove: boolean;
	readonly busy: boolean;
	readonly editing: boolean;
	readonly error?: string | undefined;
	readonly onStartEdit: (cardId: string) => void;
	readonly onCancelEdit: () => void;
	readonly onDecide: (
		card: ApprovalCardItem,
		decision: ApprovalDecision,
		edits?: { readonly editedSubject?: string; readonly editedBody?: string },
	) => Promise<void>;
}

export function ApprovalCard({
	card,
	canApprove,
	busy,
	editing,
	error,
	onStartEdit,
	onCancelEdit,
	onDecide,
}: ApprovalCardProps) {
	const { t } = useMessages(messages);
	const [draftSubject, setDraftSubject] = useState(card.editedSubject || card.subject);
	const [draftBody, setDraftBody] = useState(card.editedBody || card.body);

	useEffect(() => {
		if (editing) {
			setDraftSubject(card.editedSubject || card.subject);
			setDraftBody(card.editedBody || card.body);
		}
	}, [editing, card.editedSubject, card.subject, card.editedBody, card.body]);

	const isWaiting = card.status === "waiting";
	const displaySubject = card.status === "edited" && card.editedSubject !== "" ? card.editedSubject : card.subject;
	const displayBody = card.status === "edited" && card.editedBody !== "" ? card.editedBody : card.body;

	let statusLabel: string;
	let badgeClass: string;
	switch (card.status) {
		case "waiting":
			statusLabel = t("waitingForYou");
			badgeClass = styles.waitingBadge;
			break;
		case "approved":
			statusLabel = t("sent");
			badgeClass = styles.positiveBadge;
			break;
		case "edited":
			statusLabel = t("editedSent");
			badgeClass = styles.positiveBadge;
			break;
		case "skipped":
			statusLabel = t("skipped");
			badgeClass = styles.neutralBadge;
			break;
		default:
			statusLabel = t("cancelled");
			badgeClass = styles.neutralBadge;
			break;
	}

	const handleSaveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		await onDecide(card, "edited", {
			editedSubject: draftSubject.trim(),
			editedBody: draftBody.trim(),
		});
	};

	return (
		<article
			className={`${styles.approvalCard} ${isWaiting ? "" : styles.approvalCardSettled}`}
			data-approval-card={card.cardId}
			data-approval-status={card.status}
		>
			<header className={styles.approvalHeader}>
				<span className={styles.approvalTitle}>{card.title}</span>
				<span className={badgeClass} data-approval-badge={card.status}>
					{statusLabel}
				</span>
			</header>

			{editing && isWaiting ? (
				<form className={styles.approvalEditForm} onSubmit={handleSaveEdit} data-approval-edit-form={card.cardId}>
					<label className={styles.fieldGroup}>
						<span>{t("subjectLabel")}</span>
						<input
							className={styles.textInput}
							type="text"
							value={draftSubject}
							onChange={(event) => setDraftSubject(event.target.value)}
							aria-label={t("subjectLabel")}
							disabled={busy}
						/>
					</label>
					<label className={styles.fieldGroup}>
						<span>{t("bodyLabel")}</span>
						<textarea
							className={styles.textareaInput}
							value={draftBody}
							onChange={(event) => setDraftBody(event.target.value)}
							aria-label={t("bodyLabel")}
							disabled={busy}
						/>
					</label>
					<div className={styles.approvalActionBar}>
						<button className={styles.button} type="button" onClick={onCancelEdit} disabled={busy}>
							{t("cancelEdit")}
						</button>
						<button
							className={`${styles.button} ${styles.buttonPrimary}`}
							type="submit"
							disabled={busy || (draftSubject.trim() === "" && draftBody.trim() === "")}
						>
							{t("saveSend")}
						</button>
					</div>
				</form>
			) : (
				<>
					{card.targetValue !== "" || displaySubject !== "" ? (
						<div className={styles.approvalFields}>
							{card.targetValue !== "" ? (
								<>
									<span className={styles.approvalFieldLabel}>{card.targetLabel || "To"}</span>
									<span className={styles.approvalFieldValue}>{card.targetValue}</span>
								</>
							) : null}
							{displaySubject !== "" ? (
								<>
									<span className={styles.approvalFieldLabel}>{t("subjectLabel")}</span>
									<span className={styles.approvalFieldValue}>{displaySubject}</span>
								</>
							) : null}
						</div>
					) : null}

					{displayBody !== "" ? <p className={styles.approvalBody}>{displayBody}</p> : null}

					{card.diffText !== "" ? (
						<pre className={styles.diffBlock} title={t("diffLabel")}>
							{card.diffText}
						</pre>
					) : null}

					{isWaiting && canApprove ? (
						<div className={styles.approvalActionBar}>
							<button
								className={styles.button}
								type="button"
								disabled={busy}
								onClick={() => void onDecide(card, "skipped")}
							>
								{t("skip")}
							</button>
							<button
								className={styles.button}
								type="button"
								disabled={busy}
								onClick={() => void onDecide(card, "cancelled")}
							>
								{t("cancel")}
							</button>
							<button
								className={styles.button}
								type="button"
								disabled={busy}
								onClick={() => onStartEdit(card.cardId)}
							>
								{t("edit")}
							</button>
							<button
								className={`${styles.button} ${styles.buttonPrimary}`}
								type="button"
								disabled={busy}
								onClick={() => void onDecide(card, "approved")}
							>
								{t("send")}
							</button>
						</div>
					) : null}
				</>
			)}

			{error ? <ErrorLine text={error} /> : null}
		</article>
	);
}
