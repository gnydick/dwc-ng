import ModelObject, { live } from "../../ModelObject";
import type { Authoritative, IModelObject } from "../../ModelObject";
import { FilamentMonitorType } from "./FilamentMonitorBase";
import { Duet3DFilamentMonitor } from "./Duet3DFilamentMonitor";
import { getFilamentMonitor } from "./index";

export class LaserFilamentMonitorCalibrated extends ModelObject {
    @live percentMax: number = 0;
    @live percentMin: number = 0;
    @live sensitivity: number = 0;
    @live totalDistance: number = 0;
}

export class LaserFilamentMonitorConfigured extends ModelObject {
    allMoves: boolean = false;
    calibrationFactor: number = 0;
    percentMax: number = 0;
    percentMin: number = 0;
    sampleDistance: number = 0;
}

export class LaserFilamentMonitor extends Duet3DFilamentMonitor {
    constructor() {
        super(FilamentMonitorType.laser);
        ModelObject.wrapModelProperty(this, "calibrated", LaserFilamentMonitorCalibrated);
    }

    @live calibrated: LaserFilamentMonitorCalibrated | null = null;
    readonly configured: LaserFilamentMonitorConfigured = new LaserFilamentMonitorConfigured();

    override update(jsonElement: any, authoritative: Authoritative = false): IModelObject | null {
        if (jsonElement === null) {
            return null;
        }

        if (typeof jsonElement.type === "string" && jsonElement.type !== this.type) {
            return getFilamentMonitor(jsonElement.type).update(jsonElement, authoritative);
        }
        return super.update(jsonElement, authoritative);
    }
}

export default LaserFilamentMonitor
