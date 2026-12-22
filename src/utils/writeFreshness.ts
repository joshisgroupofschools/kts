/** Reject staff writes until the current school snapshot has been verified. */
export function assertCurrentSchoolData(isOnline: boolean): void {
  if (!isOnline) {
    throw new Error('The latest school data has not been checked yet. Wait for the update before saving this action.');
  }
}
