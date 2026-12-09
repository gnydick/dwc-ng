import ModelObject, { live } from "../ModelObject";
import Compatibility from "./Compatibility";

export enum DistanceUnit {
    mm ="mm",
    inch = "in"
}

export enum InputChannelState {
    awaitingAcknowledgement = "awaitingAcknowledgement",
    idle = "idle",
    executing = "executing",
    waiting = "waiting",
    reading = "reading",
    unused = "unused"
}

export class InputChannel extends ModelObject {
    @live active: boolean = true;
    axesRelative: boolean = false;
    compatibility: Compatibility = Compatibility.RepRapFirmware;
    @live currentFile: string | null = null;
    distanceUnit: DistanceUnit = DistanceUnit.mm;
    drivesRelative: boolean = true;
    @live feedRate: number = 50;
    @live inMacro: boolean = false;
    inverseTimeMode: boolean = false;
    macroRestartable: boolean = false;
    @live motionSystem: number = 0;
    name: string = "";
    selectedPlane: number = 0;
    stackDepth: number = 0;
    @live state: InputChannelState = InputChannelState.unused;
    @live lineNumber: number | bigint = 0;
    volumetric: boolean = false;
}

export default InputChannel
