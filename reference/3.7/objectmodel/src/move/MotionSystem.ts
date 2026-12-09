import ModelObject, { live } from "../ModelObject";
import ModelCollection from "../ModelCollection";
import RestorePoint from "../state/RestorePoint";
import { MoveRotation } from ".";

export class MotionSystemCurrentMove extends ModelObject {
    @live acceleration: number = 0;
    @live deceleration: number = 0;
    @live distance: number = 0;
    @live duration: number = 0;
    @live extrusionRate: number = 0;
    @live filePosition: number | null = null;
    @live requestedSpeed: number = 0;
    @live topSpeed: number = 0;
}

export class MotionSystem extends ModelObject {
    @live readonly currentMove: MotionSystemCurrentMove = new MotionSystemCurrentMove();
    currentObject: number | null = null;
    @live currentTool: number = -1;
    nextTool: number = -1;
    previousTool: number = -1;
    printingAcceleration: number = 10000;
    readonly restorePoints: ModelCollection<RestorePoint> = new ModelCollection(RestorePoint);
    @live readonly rotation: MoveRotation = new MoveRotation();
    speedFactor: number = 1;
    travelAcceleration: number = 10000;
    @live userPosition: Array<number> = [];
    @live virtualEPos: number = 0;
    workplaceNumber: number = 0;
}

export default MotionSystem
