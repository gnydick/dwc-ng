import ModelObject, { live } from "../../ModelObject";
import type { Authoritative, IModelObject } from "../../ModelObject";
import FilamentMonitorBase, { FilamentMonitorType } from "./FilamentMonitorBase";
import { getFilamentMonitor } from "./index";

export class PulsedFilamentMonitorCalibrated extends ModelObject {
    @live mmPerPulse: number = 0;
    @live percentMax: number = 0;
    @live percentMin: number = 0;
    @live totalDistance: number = 0;
}

export class PulsedFilamentMonitorConfigured extends ModelObject {
    mmPerPulse: number = 0;
    percentMax: number = 0;
    percentMin: number = 0;
    sampleDistance: number = 0;
}

export class PulsedFilamentMonitor extends FilamentMonitorBase {
    constructor() {
        super(FilamentMonitorType.pulsed);
        ModelObject.wrapModelProperty(this, "calibrated", PulsedFilamentMonitorCalibrated);
    }

    @live calibrated: PulsedFilamentMonitorCalibrated | null = null;
    readonly configured: PulsedFilamentMonitorConfigured = new PulsedFilamentMonitorConfigured();
    @live position: number = 0;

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

export default PulsedFilamentMonitor
