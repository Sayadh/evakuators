/** Stopping a location task the OS has already unregistered — expo-task-manager's TaskNotFoundException */
export function isTaskGone(error: unknown): boolean {
  return error instanceof Error && /TaskNotFoundException|not found for app ID/i.test(error.message)
}
