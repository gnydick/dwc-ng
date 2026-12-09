import ModelObject, { live, obsolete, verbose } from "../ModelObject";
import ModelCollection from "../ModelCollection";
import MessageBox from "./MessageBox";
import RestorePoint from "./RestorePoint";
import { MachineStatus } from "./MachineStatus";

export class BeepRequest extends ModelObject {
    duration: number = 0;
    frequency: number = 0;
}

export class GpOutputPort extends ModelObject {
    freq: number = 0;
    @live pwm: number = 0;
}

export enum LogLevel {
    debug = "debug",
    info = "info",
    warn = "warn",
    off = "off"
}

export enum MachineMode {
    fff = "FFF",
    cnc = "CNC",
    laser = "Laser"
}

export class StartupError extends ModelObject {
    file: string = "";
    line: number = -1;
    message: string = "";
}

export class State extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "beep", BeepRequest);
        ModelObject.wrapModelProperty(this, "startupError", StartupError);
        ModelObject.wrapModelProperty(this, "messageBox", MessageBox);
    }
    atxPower: boolean | null = null;
    atxPowerPort: string | null = null;
    beep: BeepRequest | null = null;
    @live currentTool: number = -1;
    deferredPowerDown: boolean | null = null;
    displayMessage: string = "";
    @live readonly gpOut: ModelCollection<GpOutputPort | null> = new ModelCollection(GpOutputPort);
    @live laserPwm: number | null = null;
    logFile: string | null = null;
    logLevel: LogLevel = LogLevel.off;
    messageBox: MessageBox | null = null;
    machineMode: MachineMode = MachineMode.fff;
    macroRestarted: boolean = false;
    @live msUpTime: number = 0;
    /**
     * @deprecated use move.motionSystems[].nextTool instead
     */
    @obsolete nextTool: number = -1;
    pluginsStarted: boolean = false;
    powerFailScript: string | null = null;
    /**
     * @deprecated use move.motionSystems[].previousTool instead
     */
    @obsolete previousTool: number = -1;
    /**
     * @deprecated use move.motionSystems[].restorePoints instead
     */
    @obsolete readonly restorePoints: ModelCollection<RestorePoint> = new ModelCollection(RestorePoint);
    startupError: StartupError | null = null;
    @live status: MachineStatus = MachineStatus.starting;
    thisActive: boolean | null = null;
    @verbose thisInput: number | null = null;
    @live time: string | null = null;
    @live upTime: number = 0;
}

export default State

export * from "./MachineStatus";
export * from "./MessageBox";
export * from "./RestorePoint";
