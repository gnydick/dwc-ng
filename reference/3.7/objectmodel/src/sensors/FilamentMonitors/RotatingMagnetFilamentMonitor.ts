import ModelObject, { live } from "../../ModelObject";
import type { Authoritative, IModelObject } from "../../ModelObject";
import { FilamentMonitorType } from "./FilamentMonitorBase";
import { Duet3DFilamentMonitor } from "./Duet3DFilamentMonitor";
import { getFilamentMonitor } from "./index";

export class RotatingMagnetFilamentMonitorCalibrated extends ModelObject {
    @live mmPerRev: number = 0;
    @live percentMax: number = 0;
    @live percentMin: number = 0;
    @live totalDistance: number = 0;
}

export class RotatingMagnetFilamentMonitorConfigured extends ModelObject {
    allMoves: boolean = false;
    mmPerRev: number = 0;
    percentMax: number = 0;
    percentMin: number = 0;
    sampleDistance: number = 0;
}

export class RotatingMagnetFilamentMonitor extends Duet3DFilamentMonitor {
    constructor() {
        super(FilamentMonitorType.rotatingMagnet);
        ModelObject.wrapModelProperty(this, "calibrated", RotatingMagnetFilamentMonitorCalibrated);
    }

    @live agc: number | null = null;
    @live calibrated: RotatingMagnetFilamentMonitorCalibrated | null = null;
    readonly configured: RotatingMagnetFilamentMonitorConfigured = new RotatingMagnetFilamentMonitorConfigured();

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

export default RotatingMagnetFilamentMonitor
