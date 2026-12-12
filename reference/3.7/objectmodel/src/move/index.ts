import ModelObject, { live, obsolete } from "../ModelObject";
import ModelCollection from "../ModelCollection";

import Axis from "./Axis";
import Extruder from "./Extruder";
import InputShaping from "./InputShaping";
import KeepoutZone from "./KeepoutZone";
import MotionSystem from "./MotionSystem";
import MoveCalibration from "./MoveCalibration";
import MoveCompensation from "./MoveCompensation";

import Kinematics, { CoreKinematics, KinematicsName } from "./kinematics";

export class CurrentMove extends ModelObject {
    @live acceleration: number = 0;
    @live deceleration: number = 0;
    @live distance: number = 0;
    @live duration: number = 0;
    @live extrusionRate: number = 0;
    @live filePosition: number | null = null;
    @live laserPwm: number | null = null;
    @live requestedSpeed: number = 0;
    @live topSpeed: number = 0;
}

export class MotorsIdleControl extends ModelObject {
    factor: number = 0.3;
    timeout: number = 30;
}

export class MoveQueueItem extends ModelObject {
    gracePeriod: number = 0;
    length: number = 0;
}

export class MoveRotation extends ModelObject {
    @live angle: number = 0;
    @live centre: Array<number> = [0, 0];
}

export class Move extends ModelObject {
    accelerationTime: number | null = null;
    @live readonly axes: ModelCollection<Axis> = new ModelCollection(Axis);
    backlashFactor: number = 10;
    readonly calibration: MoveCalibration = new MoveCalibration();
    readonly compensation: MoveCompensation = new MoveCompensation();
    @live readonly currentMove: CurrentMove = new CurrentMove();
    @live readonly extruders: ModelCollection<Extruder> = new ModelCollection(Extruder);
    readonly idle: MotorsIdleControl = new MotorsIdleControl();
    readonly keepout: ModelCollection<KeepoutZone | null> = new ModelCollection(KeepoutZone);
    kinematics: Kinematics = new CoreKinematics(KinematicsName.cartesian);
    limitAxes: boolean = true;
    minSpeed: number = 30;
    noMovesBeforeHoming: boolean = true;
    @live readonly motionSystems: ModelCollection<MotionSystem> = new ModelCollection(MotionSystem);
    /**
     * @deprecated use motionSystems[].printingAcceleration instead
     */
    @obsolete printingAcceleration: number = 10000;
    readonly queue: ModelCollection<MoveQueueItem> = new ModelCollection(MoveQueueItem);
    /**
     * @deprecated use motionSystems[].rotation instead
     */
    @obsolete readonly rotation: MoveRotation = new MoveRotation();
    readonly shaping: InputShaping = new InputShaping();
    speedFactor: number = 1;
    /**
     * @deprecated use motionSystems[].travelAcceleration instead
     */
    @obsolete travelAcceleration: number = 10000;
    usingSCurve: boolean = false;
    /**
     * @deprecated use motionSystems[].virtualEPos instead
     */
    @live @obsolete virtualEPos: number = 0;
    /**
     * @deprecated use motionSystems[].workplaceNumber instead
     */
    @obsolete workplaceNumber: number = 0;
}

export default Move

export * from "./kinematics";

export * from "./Axis";
export * from "./DriverId";
export * from "./DriverState";
export * from "./Extruder";
export * from "./InputShaping";
export * from "./KeepoutZone";
export * from "./Microstepping";
export * from "./MoveCalibration";
export * from "./MotionSystem";
export * from "./MoveCompensation";
