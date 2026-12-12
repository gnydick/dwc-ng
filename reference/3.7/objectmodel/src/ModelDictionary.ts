import { isModelObject } from "./ModelObject";
import type { Authoritative, IModelObject } from "./ModelObject";

/**
 * Internal wrapper interface for the model dictionary class
 */
interface IModelDictionary {
    $nullDeletesKeys: boolean;
    $itemConstructor: { new(): any } | null;
}

/**
 * Dictionary class to map object model data
 */
export class ModelDictionary<T> extends Map<string, T | null> implements IModelObject {
    /**
     * Constructor of this class
     * @param nullDeletesKeys Whether setting null to items effectively deletes them
     * @param itemConstructor Item constructor type to use for type-checking
     */
    constructor(nullDeletesKeys: boolean, itemConstructor: { new(): T } | null = null) {
        super();
        Object.setPrototypeOf(this, ModelDictionary.prototype);

        Object.defineProperty(this, "$nullDeletesKeys", { enumerable: false, value: nullDeletesKeys });
        Object.defineProperty(this, "$itemConstructor", { enumerable: false, value: itemConstructor });
    }

    /**
     * Overridden set method to perform type-checks and update
     * @param key Key to set
     * @param value Value to set
     * @param authoritative Whether the given value is a complete snapshot of the item and everything below it
     */
    override set(key: string, value: T | null, authoritative: Authoritative = false): this {
        const that = this as any as IModelDictionary;

        if (value === null) {
            if (that.$nullDeletesKeys) {
                this.delete(key);
                return this;
            }
            return super.set(key, value);
        }

        const currentItem = this.get(key);
        if (currentItem == null) {
            if (that.$itemConstructor !== null && !(value instanceof that.$itemConstructor)) {
                const newItem: T = new that.$itemConstructor();
                if (isModelObject(newItem)) {
                    const updatedItem: any = newItem.update(value, authoritative);
                    return super.set(key, updatedItem as T | null);
                }
            }
        } else if (isModelObject(currentItem)) {
            const newItem = currentItem.update(value, authoritative);
            if (currentItem !== newItem) {
                return super.set(key, newItem as T | null);
            }
            return this;
        }
        return super.set(key, value);
    }

    /**
     * Update this instance from the given data
     * @param jsonElement JSON data to upgrade this instance from
     * @param authoritative Whether the given data is a complete snapshot of the items and everything below them, in which
     * case keys missing from it are removed. Dictionary entries carry no flags, so a live query never removes any
     * @returns Updated instance
     */
    update(jsonElement: any, authoritative: Authoritative = false): IModelObject | null {
        if (jsonElement === null) {
            this.clear();
        } else {
            const entries: Array<[string, any]> = (jsonElement instanceof Map) ? Array.from(jsonElement.entries()) : Object.entries(jsonElement);
            if (authoritative === true || (authoritative instanceof Object && !authoritative.live)) {
                const keys = new Set(entries.map(([key]) => key));
                for (const key of Array.from(this.keys())) {
                    if (!keys.has(key)) {
                        this.delete(key);
                    }
                }
            }
            for (const [key, value] of entries) {
                this.set(key, value as T | null, authoritative);
            }
        }
        return this;
    }

    /**
     * Convert this object to JSON
     * @returns JSON object
     */
    toJSON() {
        const json: Record<string, T | null> = {};
        for (const [key, value] of this) {
            json[key] = value;
        }
        return json;
    }
}

export default ModelDictionary

/**
 * Initialize a model dictionary from the given data
 * @param nullDeletesKeys Defines whether setting values to null deletes the corresponding key
 * @param itemConstructor Item constructor
 * @param data Data to assign
 * @returns Initialized model dictionary
 */
export function initDictionary<T>(nullDeletesKeys: boolean, itemConstructor: { new(): T }, data: Record<string, { [Property in keyof T]?: T[Property]; }>): ModelDictionary<T> {
	const result = new ModelDictionary(nullDeletesKeys, itemConstructor);
	for (let key in data) {
		const item = new itemConstructor();
		if (isModelObject(item)) {
			item.update(data[key]);
			result.set(key, item);
		} else {
			result.set(key, data[key] as T);
		}
	}
	return result;
}
