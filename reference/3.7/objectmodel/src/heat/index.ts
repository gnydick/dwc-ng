import ModelCollection from "../ModelCollection";
import ModelObject, { live, obsolete } from "../ModelObject";
import Heater from "./Heater";

export class Heat extends ModelObject {
    /**
     * @deprecated use bedHeaterMapping instead
     */
    @obsolete bedHeaters: Array<number> = new Array<number>();
    bedHeaterMapping: Array<Array<number>> = [];
    /**
     * @deprecated use chamberHeaterMapping instead
     */
    @obsolete chamberHeaters: Array<number> = new Array<number>();
    chamberHeaterMapping: Array<Array<number>> = [];
    coldExtrudeTemperature: number = 160;
    coldRetractTemperature: number = 90;
    @live readonly heaters: ModelCollection<Heater | null> = new ModelCollection(Heater);
}

export default Heat

export * from "./Heater";
export * from "./HeaterModel";
export * from "./HeaterMonitor";
