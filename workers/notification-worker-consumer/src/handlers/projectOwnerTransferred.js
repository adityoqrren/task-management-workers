import { createNotificationsForRecipients } from "../createNotifications.js";
import { resolveArchiveRecipients } from "../recipients.js";

export default async function handleProjectOwnerTransferred(event) {
  const { id: eventId, actorId, payload } = event;
  const {
    projectId,
    projectName,
    newOwnerId,
    releasedTaskCount = 0,
  } = payload;

  const recipientIds = await resolveArchiveRecipients({ projectId, actorId });

  if (recipientIds.length === 0) {
    console.log(`[NOTIFICATION] no recipients for owner transfer ${eventId}`);
    return;
  }

  const releasedMessage = `${releasedTaskCount} task assignment(s) from the previous owner were released.`;

  if (recipientIds.includes(newOwnerId)) {
    await createNotificationsForRecipients({
      eventId,
      type: "project.owner_transferred",
      actorId,
      recipientIds: [newOwnerId],
      title: "Project Ownership Transferred",
      message: `You are now the owner of project "${projectName}". ${releasedMessage}`,
      entityType: "project",
      entityId: projectId,
      projectId,
    });
  }

  const otherRecipientIds = recipientIds.filter((recipientId) => recipientId !== newOwnerId);

  if (otherRecipientIds.length > 0) {
    await createNotificationsForRecipients({
      eventId,
      type: "project.owner_transferred",
      actorId,
      recipientIds: otherRecipientIds,
      title: "Project Ownership Transferred",
      message: `Ownership of project "${projectName}" was transferred to a new owner. ${releasedMessage}`,
      entityType: "project",
      entityId: projectId,
      projectId,
    });
  }
}
