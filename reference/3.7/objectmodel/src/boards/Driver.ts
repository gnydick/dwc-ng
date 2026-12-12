import { ModelObject, live } from "..";

export class BoardClosedLoopCurrentFraction extends ModelObject {
    @live avg: number = 0;
    @live max: number = 0;
}

export class BoardClosedLoopPositionError extends ModelObject {
    @live max: number = 0;
    @live rms: number = 0;
}

export class DriverClosedLoop extends ModelObject {
    @live readonly currentFraction: BoardClosedLoopCurrentFraction = new BoardClosedLoopCurrentFraction();
    @live readonly positionError: BoardClosedLoopPositionError = new BoardClosedLoopPositionError();
}

export enum DriverMode {
    constantOffTime = 0,
    randomOffTime = 1,
    spreadCycle = 2,
    stealthChop = 3,
    direct = 4,
    assistedOpen = 5,
    unknown = 6
}

export class DriverConfig extends ModelObject {
    direction: boolean = true;
    mode: DriverMode | null = null;
}

export default class Driver extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "closedLoop", DriverClosedLoop);
        ModelObject.wrapModelProperty(this, "config", DriverConfig);
    }

    @live closedLoop: DriverClosedLoop | null = null;
    config: DriverConfig = new DriverConfig();
    @live status: number = 0;
}
