import type { Job } from "./types.ts";
import { MACHINE_STATUSES, MachineStatus, jobViewOf } from "./machineStatus.ts";

/** RRF statuses where a job is on the machine and controllable — read off
 *  the one table that decides it (machineStatus.ts jobViewOf), not a second list. */
export const ACTIVE_STATUSES: ReadonlySet<string> = new Set(MACHINE_STATUSES.filter(s => isJobActive(s)));

/**
 * The job's file, or null. An idle machine can still carry a job.file object
 * whose fields are null — only a file that names itself is real. One
 * definition (it was copied verbatim in three components before the compose
 * conversion).
 */
export function jobFileOf(job: Job): Job["file"] {
	const f = job.file;
	return f !== null && typeof f.fileName === "string" && f.fileName.length > 0 ? f : null;
}

/**
 * A job is on the machine: determined by STATUS alone (machineStatus.ts
 * jobViewOf, which says why). An unknown status is not an active job — and is
 * not "no job" either, which is why the cards ask jobViewOf and not this.
 */
export function isJobActive(status: string): boolean {
	return jobViewOf(MachineStatus.read(status)).kind === "active";
}
