import { upsertLog, getUserById } from "../repository/activityLogRepository.js";

export default async function handleProjectOwnerTransferred(event) {
  console.log(`message in handleProjectOwnerTransferred: ${JSON.stringify(event)}`);
  const { id: eventId, actorId, payload } = event;
  const {
    projectId,
    projectName,
    previousOwnerId,
    newOwnerId,
    releasedTaskCount = 0,
  } = payload;

  try {
    const actor = await getUserById(actorId ?? previousOwnerId);
    const actorName = actor?.name ?? "Unknown user";

    const newOwner = await getUserById(newOwnerId);
    const newOwnerName = newOwner?.name ?? "Unknown user";

    const logSaved = await upsertLog({
      eventId,
      type: "project.owner_transferred",
      targetUserId: newOwnerId,
      actorId,
      message: `${actorName} transferred ownership of project "${projectName}" to ${newOwnerName} (${releasedTaskCount} task assignment(s) released).`,
      entityType: "project",
      entityId: projectId,
      entityTitle: projectName,
      projectName,
      projectId,
    });

    if (!logSaved) {
      throw new Error("Log owner transfer error to save");
    }

    console.log("Log owner transfer success to save");
  } catch (error) {
    console.log(`error log owner transfer : ${error.message}`);
  }
}
