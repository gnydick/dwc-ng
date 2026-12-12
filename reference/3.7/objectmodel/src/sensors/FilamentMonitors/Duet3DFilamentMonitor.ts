import { live } from "../../ModelObject";
import { FilamentMonitorBase, FilamentMonitorType } from "./FilamentMonitorBase";

export class Duet3DFilamentMonitor extends FilamentMonitorBase {
    @live avgPercentage: number | null = null;
    @live lastPercentage: number | null = null;
    @live maxPercentage: number | null = null;
    @live minPercentage: number | null = null;
    @live position: number = 0;
    @live totalExtrusion: number = 0;

    constructor(type: FilamentMonitorType = FilamentMonitorType.unknown) {
        super(type);
    }
}

export default Duet3DFilamentMonitor
