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
import { ExperienceLevel, ExternalSource, JobStatus, JobVisibility, PaymentType } from './enums';
import { Category, Skill } from './category.entity';
import { Community, Lga, State, Ward } from './location.entity';
import { User } from './user.entity';

@Entity('jobs')
export class Job {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  reference: string;

  @Column()
  clientId: string;

  @ManyToOne(() => User, (user) => user.id, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clientId' })
  client: User;

  /** When a client requests one specific pro, that pro is recorded here. */
  @Column({ nullable: true })
  requestedWorkerId: string;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'requestedWorkerId' })
  requestedWorker: User;

  @Column()
  title: string;

  @Column()
  slug: string;

  @Column({ type: 'text' })
  description: string;

  @Column()
  categoryId: string;

  @ManyToOne(() => Category, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'categoryId' })
  category: Category;

  @Column({ nullable: true })
  subcategoryId: string;

  @Column()
  stateId: string;

  @ManyToOne(() => State, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'stateId' })
  state: State;

  /** Optional only for jobs imported from external boards, which often name just a city. */
  @Column({ nullable: true })
  lgaId: string;

  @ManyToOne(() => Lga, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'lgaId' })
  lga: Lga;

  @Column({ nullable: true })
  wardId: string;

  @ManyToOne(() => Ward, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'wardId' })
  ward: Ward;

  @Column({ nullable: true })
  communityId: string;

  @ManyToOne(() => Community, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'communityId' })
  community: Community;

  @Column({ default: 10 })
  radiusKm: number;

  @Column({ nullable: true })
  minBudget: number;

  @Column({ nullable: true })
  maxBudget: number;

  @Column({ type: 'enum', enum: PaymentType, default: PaymentType.FIXED })
  paymentType: PaymentType;

  @Column({ default: false })
  negotiable: boolean;

  @Column({ type: 'enum', enum: ExperienceLevel, nullable: true })
  experienceLevel: ExperienceLevel;

  @Column({ default: 1 })
  workersNeeded: number;

  @Column({ nullable: true })
  availability: string;

  @Column({ nullable: true })
  deadline: Date;

  @Column({ nullable: true })
  duration: string;

  @Column({ type: 'enum', enum: JobStatus, default: JobStatus.DRAFT })
  status: JobStatus;

  @Column({ type: 'enum', enum: JobVisibility, default: JobVisibility.STANDARD })
  visibility: JobVisibility;

  @Column({ default: false })
  isFeatured: boolean;

  @Column({ default: false })
  isUrgent: boolean;

  @Column({ default: false })
  isSponsored: boolean;

  @Column({ nullable: true })
  promotionExpiresAt: Date;

  @Column({ type: 'enum', enum: ExternalSource, default: ExternalSource.MANUAL })
  externalSource: ExternalSource;

  @Column({ nullable: true })
  externalId: string;

  @Column({ nullable: true })
  externalUrl: string;

  @Column({ default: 0 })
  viewCount: number;

  @Column({ default: 0 })
  applicationCount: number;

  @OneToMany(() => JobSkill, (skill) => skill.job, { cascade: true })
  skills: JobSkill[];

  @OneToMany(() => JobAttachment, (attachment) => attachment.job, { cascade: true })
  attachments: JobAttachment[];

  /** Agreed price split: materials are paid to the artisan at funding, workmanship stays in escrow. */
  @Column({ type: 'int', nullable: true })
  materialsCost: number;

  @Column({ type: 'int', nullable: true })
  workmanshipCost: number;

  /** True when the client asked a Trovia agent to monitor this job. */
  @Column({ default: false })
  agentMonitoring: boolean;

  @Column({ type: 'int', nullable: true })
  agentFee: number;

  @Column({ type: 'timestamptz', nullable: true })
  agreedAt: Date | null;

  @OneToMany(() => JobProgressUpdate, (update) => update.job, { cascade: true })
  progress: JobProgressUpdate[];

  @Column({ nullable: true })
  publishedAt: Date;

  @Column({ nullable: true })
  completedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('job_skills')
export class JobSkill {
  @Column()
  jobId: string;

  @Column()
  skillId: string;

  @ManyToOne(() => Job, (job) => job.skills, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'jobId' })
  job: Job;

  @ManyToOne(() => Skill, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'skillId' })
  skill: Skill;

  @PrimaryGeneratedColumn('uuid')
  id: string;
}

/** A photo, video or note the hired artisan posts to show the client how the work is going. */
@Entity('job_progress_updates')
export class JobProgressUpdate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  jobId: string;

  @ManyToOne(() => Job, (job) => job.progress, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'jobId' })
  job: Job;

  @Column()
  workerId: string;

  @Column({ type: 'text', nullable: true })
  note: string;

  /** Photos and videos of the progress: [{ url, type: 'image' | 'video' }]. */
  @Column({ type: 'jsonb', nullable: true })
  media: { url: string; type: string }[] | null;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('job_attachments')
export class JobAttachment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  jobId: string;

  @ManyToOne(() => Job, (job) => job.attachments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'jobId' })
  job: Job;

  @Column()
  url: string;

  @Column({ default: 'image' })
  type: string;

  @Column({ nullable: true })
  name: string;

  @CreateDateColumn()
  createdAt: Date;
}
