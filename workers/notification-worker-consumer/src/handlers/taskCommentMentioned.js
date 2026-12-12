import prisma from "../config/db.js";
import { publishNotification } from "../publishNotification.js";

const MENTION_NOTIFICATION_TYPE = 'task.comment.mentioned';

/*
 * Mention recipients are resolved from the database, never from the event alone:
 * an old event must not notify a user that has since been removed from the
 * comment. Revoking stale rows also makes the worker a safety net for the API.
 */
export default async function handleTaskCommentMentioned(event) {
  console.log(`message: ${JSON.stringify(event)}`);

  const { id: eventId, payload, actorId } = event;

  if (!payload?.commentId) {
    console.log('[NOTIFICATION] task.comment.mentioned without commentId, ignored');
    return;
  }

  try {
    const comment = await prisma.taskComments.findUnique({
      where: { id: payload.commentId },
      select: { id: true, userId: true },
    });

    if (!comment) {
      console.log(`[NOTIFICATION] comment ${payload.commentId} no longer exists, ignored`);
      return;
    }

    const mentionRows = await prisma.taskCommentMentions.findMany({
      where: { taskCommentId: payload.commentId },
      select: { mentionedUserId: true },
    });

    const mentionedUserIds = [
      ...new Set(mentionRows.map((row) => row.mentionedUserId).filter(Boolean)),
    ];

    const activeMemberRows = mentionedUserIds.length > 0
      ? await prisma.projectMembers.findMany({
        where: {
          projectId: payload.projectId,
          isActive: true,
          userId: { in: mentionedUserIds },
        },
        select: { userId: true },
      })
      : [];

    const activeMemberIds = new Set(activeMemberRows.map((row) => row.userId));
    const actorUserId = actorId ?? payload.commentOwnerId ?? null;

    const recipientIds = mentionedUserIds.filter(
      (userId) => activeMemberIds.has(userId) && userId !== actorUserId,
    );

    // Safety net: revoke notifications of users that are no longer mentioned.
    await prisma.notifications.updateMany({
      where: {
        commentId: payload.commentId,
        type: MENTION_NOTIFICATION_TYPE,
        revokedAt: null,
        ...(recipientIds.length > 0
          ? { recipientId: { notIn: recipientIds } }
          : {}),
      },
      data: { revokedAt: new Date() },
    });

    if (recipientIds.length === 0) {
      console.log(`[NOTIFICATION] no mention recipients for comment ${payload.commentId}`);
      return;
    }

    // One valid notification per recipient per comment: unchanged mentions do not re-notify.
    const existingRows = await prisma.notifications.findMany({
      where: {
        commentId: payload.commentId,
        type: MENTION_NOTIFICATION_TYPE,
        revokedAt: null,
        recipientId: { in: recipientIds },
      },
      select: { recipientId: true },
    });

    const alreadyNotified = new Set(existingRows.map((row) => row.recipientId));
    const newRecipientIds = recipientIds.filter((userId) => !alreadyNotified.has(userId));

    if (newRecipientIds.length === 0) {
      console.log(`[NOTIFICATION] no new mention recipients for comment ${payload.commentId}`);
      return;
    }

    const actorName = payload.actorName || 'Someone';
    const message = `${actorName} mentioned you in a comment on task "${payload.taskTitle}" in project "${payload.projectName}".`;

    const created = await prisma.notifications.createManyAndReturn({
      data: newRecipientIds.map((recipientId) => ({
        eventId,
        type: MENTION_NOTIFICATION_TYPE,
        recipientId,
        actorId: actorUserId,
        title: 'New Mention',
        message,
        entityType: 'task',
        entityId: payload.taskId,
        projectId: payload.projectId,
        commentId: payload.commentId,
      })),
      skipDuplicates: true,
    });

    for (const notif of created) {
      await publishNotification(notif.recipientId, {
        id: notif.id,
        type: notif.type,
        title: notif.title,
        message: notif.message,
        projectId: notif.projectId,
        entityType: notif.entityType,
        entityId: notif.entityId,
        createdAt: notif.createdAt,
      });
    }

    console.log(`[NOTIFICATION] created ${created.length} mention notification(s) for comment ${payload.commentId}`);
  } catch (error) {
    console.log(`error comment mentioned : ${error.message}`);
  }
}
