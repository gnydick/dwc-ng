import ModelObject, { live, obsolete } from "../ModelObject";
import DriverId from "./DriverId";
import DriverState from "./DriverState";
import Microstepping from "./Microstepping";

export class ExtruderNonlinear extends ModelObject {
    a: number = 0;
    b: number = 0;
    upperLimit: number = 0.2;
}

export class ExtruderPressureAdvance extends ModelObject {
    d: number | null = null;
    k0: number = 0;
    k1: number = 0;
}

export class Extruder extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "driver", DriverId);
    }

    acceleration: number = 500;
    current: number = 0;
    driver: DriverId | null = null;
    filament: string = "";
    filamentDiameter: number = 1.75;
    factor: number = 1;
    jerk: number = 15;
    readonly microstepping: Microstepping = new Microstepping();
    readonly nonlinear: ExtruderNonlinear = new ExtruderNonlinear();
    percentCurrent: number = 100;
    percentStstCurrent: number | null = null;
    phaseStep: boolean | null = null;
    @live position: number = 0;
    readonly pressAdv: ExtruderPressureAdvance = new ExtruderPressureAdvance();
    /**
     * @deprecated use pressAdv.k0 instead
     */
    @obsolete pressureAdvance: number = 0;
    printingJerk: number = 15;
    @live rawPosition: number = 0;
    speed: number = 100;
    @live state: DriverState = DriverState.disabled;
    stepsPerMm: number = 420;
}

export default Extruder
