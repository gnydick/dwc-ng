import ModelObject, { live, verbose } from "../ModelObject";

export enum SpindleState {
    unconfigured = "unconfigured",
    stopped = "stopped",
    forward = "forward",
    reverse = "reverse"
}

export enum SpindleType {
    enaDir = "enaDir",
    fwdRev = "fwdRev"
}

export class Spindle extends ModelObject {
    active: number | null = null;
    canReverse: boolean | null = null;
    @live current: number | null = null;
    @verbose frequency: number | null = null;
    @verbose idlePwm: number | null = null;
    @verbose min: number | null = null;
    @verbose minPwm: number | null = null;
    @verbose max: number | null = null;
    @verbose maxPwm: number | null = null;
    @live state: SpindleState = SpindleState.unconfigured;
    @verbose type: SpindleType | null = null;
}

export default Spindle
