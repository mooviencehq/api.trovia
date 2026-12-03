import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('states')
export class State {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  name: string;

  @Column({ unique: true })
  code: string;

  @OneToMany(() => Lga, (lga) => lga.state)
  lgas: Lga[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('lgas')
export class Lga {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column()
  stateId: string;

  @ManyToOne(() => State, (state) => state.lgas, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stateId' })
  state: State;

  @OneToMany(() => Ward, (ward) => ward.lga)
  wards: Ward[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('wards')
export class Ward {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column()
  lgaId: string;

  @ManyToOne(() => Lga, (lga) => lga.wards, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lgaId' })
  lga: Lga;

  @OneToMany(() => Community, (community) => community.ward)
  communities: Community[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('communities')
export class Community {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column()
  wardId: string;

  @ManyToOne(() => Ward, (ward) => ward.communities, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'wardId' })
  ward: Ward;

  @Column({ type: 'float', nullable: true })
  latitude: number;

  @Column({ type: 'float', nullable: true })
  longitude: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
