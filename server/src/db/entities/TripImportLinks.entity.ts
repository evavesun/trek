import { EntityRepositoryType, PrimaryKeyProp, type Ref, defineEntity, p } from '@mikro-orm/core';
import { TripImportLinksRepository } from '../repositories/TripImportLinks.repository';
import { Trips } from './Trips.entity';

export class TripImportLinks {
  [EntityRepositoryType]?: TripImportLinksRepository;
  [PrimaryKeyProp]?: ['trip', 'source_key'];
  trip!: Ref<Trips>;
  trip_id!: number;
  source_key!: string;
  target_id!: number;
}

export const TripImportLinksSchema = defineEntity({
  class: TripImportLinks,
  repository: () => TripImportLinksRepository,
  uniques: [{ properties: ['trip', 'source_key'] }],
  properties: {
    trip: () => p.manyToOne(Trips).primary().ref().deleteRule('cascade').hidden(),
    trip_id: p.integer().persist(false),
    source_key: p.text().primary(),
    target_id: p.integer(),
  },
});
