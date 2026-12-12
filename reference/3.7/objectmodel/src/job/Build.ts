import ModelCollection from "../ModelCollection";
import ModelObject, { live } from "../ModelObject";

export class BuildObject extends ModelObject {
    cancelled: boolean = false;
    name: string | null = null;
    x: Array<number | null> = new Array<number | null>();
    y: Array<number | null> = new Array<number | null>();
}

export class Build extends ModelObject {
    @live currentObject: number = -1;
    m486Names: boolean = false;
    m486Numbers: boolean = false;
    readonly objects: ModelCollection<BuildObject> = new ModelCollection(BuildObject);
}

export default Build
