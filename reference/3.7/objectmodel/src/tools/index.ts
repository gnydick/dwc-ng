import ModelObject, { live, obsolete } from "../ModelObject";

import ToolRetraction from "./ToolRetraction";

export enum ToolState {
    off = "off",
    active = "active",
    standby = "standby"
}

export class Tool extends ModelObject {
    @live active: Array<number> = [];
    axes: Array<Array<number>> = [];
    extruders: Array<number> = [];
    fans: Array<number> = [];
    /** @deprecated use feedForwardPwm instead */
    @obsolete feedForward: Array<number> = [];
    feedForwardAdvance: number = 0;
    feedForwardPwm: Array<number> = [];
    feedForwardTemp: Array<number> = [];
    filamentExtruder: number = -1;
    heaters: Array<number> = [];
    @live isRetracted: boolean = false;
    mix: Array<number> = [];
    name: string = "";
    number: number = 0;
    offsets: Array<number> = [];
    offsetsProbed: number = 0;
    retraction: ToolRetraction = new ToolRetraction();
    spindle: number = -1;
    spindleRpm: number = 0;
    @live standby: Array<number> = [];
    @live state: ToolState = ToolState.off;
}

export default Tool
