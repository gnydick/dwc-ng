import ModelObject, { live, obsolete } from "../ModelObject";

export enum ProbeType {
    none = 0,
    analog = 1,
    dumbModulated = 2,
    alternateAnalog_obsolete = 3,
    endstopSwitch_obsolete = 4,
    digital = 5,
    e1Switch_obsolete = 6,
    zSwitch_obsolete = 7,
    unfilteredDigital = 8,
    blTouch = 9,
    zMotorStall = 10,
    scanningAnalog = 11,
    loadCell = 12
}

export class ProbeLoadCell extends ModelObject {
    @live force: number = 0;
    gramsPerCount: number = 0;
    preload: number = 0;
    preloadWindow: Array<number> = [0, 0];
}

export class ProbeTouchMode extends ModelObject {
    active: boolean = false;
    speed: number = 0;
    triggerHeight: number = 0;
    threshold: number = 0;
}

export class Probe extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "loadCell", ProbeLoadCell);
        ModelObject.wrapModelProperty(this, "touchMode", ProbeTouchMode);
    }

    calibrationTemperature: number = 0;
    deployedByUser: boolean = false;
    disablesHeaters: boolean = false;

    /**
     * @deprecated use diveHeights[0] instead
     */
    @obsolete diveHeight: number = 5;

    diveHeights: Array<number> = [0, 0];
    isCalibrated: boolean | null = null;
    lastStopHeight: number = 0;
    @live loadCell: ProbeLoadCell | null = null;
    maxProbeCount: number = 1;
    @live measuredHeight: number | null = null;
    offsets: Array<number> = [0, 0];
    recoveryTime: number = 0;
    scanCoefficients: Array<number> | null = null;
    speeds: Array<number> = [2, 2];
    temperatureCoefficients: Array<number> = [0, 0];
    threshold: number = 500;
    tolerance: number = 0.03;
    touchMode: ProbeTouchMode | null = null;
    travelSpeed: number = 6000;
    triggerHeight: number = 0.7;
    type: ProbeType = ProbeType.none;
    @live value: Array<number> = [];
}

export default Probe
