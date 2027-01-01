import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { AccountType, BadgeType, UserStatus, VerificationStatus } from './enums';
import { Community, Lga, State, Ward } from './location.entity';
import { Category, Skill } from './category.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, nullable: true })
  email: string;

  @Column({ unique: true, nullable: true })
  phone: string;

  @Column({ nullable: true })
  passwordHash: string;

  @Column()
  fullName: string;

  @Column({ nullable: true })
  avatarUrl: string;

  @Column({ type: 'enum', enum: AccountType, default: AccountType.WORKER })
  accountType: AccountType;

  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.ACTIVE })
  status: UserStatus;

  @Column({ default: false })
  emailVerified: boolean;

  @Column({ default: false })
  phoneVerified: boolean;

  @Column({ default: false })
  twoFactorEnabled: boolean;

  /** Notification types the user has switched off, e.g. { MESSAGE: false }. Missing keys mean on. */
  @Column({ type: 'jsonb', nullable: true })
  notificationPreferences: Record<string, boolean> | null;

  @Column({ nullable: true })
  twoFactorSecret: string;

  /** Set whenever the password changes; tokens issued before this are rejected. */
  @Column({ type: 'timestamptz', nullable: true })
  passwordChangedAt: Date | null;

  /** Last time we emailed this user to finish updating their account. */
  @Column({ type: 'timestamptz', nullable: true })
  profileReminderSentAt: Date | null;

  @Column({ default: 50 })
  trustScore: number;

  @Column({ nullable: true })
  socialProvider: string;

  @Column({ nullable: true })
  socialProviderId: string;

  @Column({ nullable: true })
  stateId: string;

  @ManyToOne(() => State, { nullable: true })
  @JoinColumn({ name: 'stateId' })
  state: State;

  @Column({ nullable: true })
  lgaId: string;

  @ManyToOne(() => Lga, { nullable: true })
  @JoinColumn({ name: 'lgaId' })
  lga: Lga;

  @Column({ nullable: true })
  wardId: string;

  @ManyToOne(() => Ward, { nullable: true })
  @JoinColumn({ name: 'wardId' })
  ward: Ward;

  @Column({ nullable: true })
  communityId: string;

  @ManyToOne(() => Community, { nullable: true })
  @JoinColumn({ name: 'communityId' })
  community: Community;

  /** Free-text street or area typed by the user when their community is not in the list. */
  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ default: false })
  locationVerified: boolean;

  @Column({ nullable: true })
  locationVerifiedAt: Date;

  @Column({ type: 'float', nullable: true })
  latitude: number;

  @Column({ type: 'float', nullable: true })
  longitude: number;

  @Column({ nullable: true })
  lastLocationCheckAt: Date;

  @OneToOne(() => WorkerProfile, (profile) => profile.user, { cascade: true })
  workerProfile: Relation<WorkerProfile>;

  @OneToOne(() => ClientProfile, (profile) => profile.user, { cascade: true })
  clientProfile: Relation<ClientProfile>;

  @OneToOne(() => ApprenticeProfile, (profile) => profile.user, { cascade: true })
  apprenticeProfile: Relation<ApprenticeProfile>;

  @OneToOne(() => Wallet, (wallet) => wallet.user, { cascade: true })
  wallet: Relation<Wallet>;

  @OneToMany(() => VerificationBadge, (badge) => badge.user)
  badges: VerificationBadge[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  /** Keeps credentials out of every API response, including users loaded as relations. */
  toJSON() {
    const { passwordHash, twoFactorSecret, ...safe } = this as any;
    return safe;
  }
}

@Entity('worker_profiles')
export class WorkerProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.workerProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ nullable: true })
  headline: string;

  @Column({ type: 'text', nullable: true })
  bio: string;

  @Column({ default: 0 })
  yearsExperience: number;

  @Column({ nullable: true })
  hourlyRate: number;

  @Column({ nullable: true })
  availability: string;

  @Column({ default: true })
  isAvailable: boolean;

  @Column({ default: 0 })
  completedJobs: number;

  @Column({ default: 0 })
  totalEarnings: number;

  @Column({ type: 'float', default: 0 })
  averageRating: number;

  @Column({ default: 0 })
  reviewCount: number;

  /** Whether this artisan accepts new apprentices. */
  @Column({ default: false })
  acceptsApprentices: boolean;

  /** Periods (in months) this artisan offers for apprenticeships. */
  @Column({ type: 'json', nullable: true })
  apprenticePeriods: number[] | null;

  /** Paid-plan workers are listed first in search until this date. */
  @Column({ type: 'timestamptz', nullable: true })
  featuredUntil: Date | null;

  @OneToMany(() => WorkerSkill, (skill) => skill.worker)
  skills: WorkerSkill[];

  @OneToMany(() => PortfolioItem, (item) => item.worker)
  portfolio: PortfolioItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('client_profiles')
export class ClientProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.clientProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ nullable: true })
  companyName: string;

  @Column({ nullable: true })
  companySize: string;

  @Column({ nullable: true })
  industry: string;

  @Column({ nullable: true })
  website: string;

  @Column({ type: 'text', nullable: true })
  about: string;

  @Column({ default: 0 })
  jobsPosted: number;

  @Column({ default: 0 })
  totalSpent: number;

  @Column({ type: 'float', default: 0 })
  averageRating: number;

  @Column({ default: 0 })
  reviewCount: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('apprentice_profiles')
export class ApprenticeProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.apprenticeProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'text', nullable: true })
  goals: string;

  @Column({ nullable: true })
  educationLevel: string;

  @Column({ nullable: true })
  preferredTrade: string;

  @Column({ nullable: true })
  availability: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('portfolio_items')
export class PortfolioItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  workerId: string;

  @ManyToOne(() => WorkerProfile, (worker) => worker.portfolio, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workerId' })
  worker: WorkerProfile;

  @Column()
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ nullable: true })
  imageUrl: string;

  @Column({ nullable: true })
  link: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('worker_skills')
export class WorkerSkill {
  @Column()
  workerId: string;

  @Column()
  skillId: string;

  @ManyToOne(() => WorkerProfile, (worker) => worker.skills, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workerId' })
  worker: WorkerProfile;

  @ManyToOne(() => Skill, (skill) => skill.id, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'skillId' })
  skill: Skill;

  @Column({ nullable: true })
  level: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;
}

@Entity('verification_badges')
export class VerificationBadge {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @ManyToOne(() => User, (user) => user.badges, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'enum', enum: BadgeType })
  type: BadgeType;

  @Column({ type: 'enum', enum: VerificationStatus, default: VerificationStatus.PENDING })
  status: VerificationStatus;

  @Column({ nullable: true })
  documentUrl: string;

  @Column({ type: 'text', nullable: true })
  note: string;

  @Column({ nullable: true })
  verifiedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('otps')
export class Otp {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  userId: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  destination: string;

  @Column()
  codeHash: string;

  @Column({ default: 'PHONE_VERIFICATION' })
  purpose: string;

  @Column()
  expiresAt: Date;

  @Column({ nullable: true })
  consumedAt: Date;

  /** Failed verification attempts against this code. */
  @Column({ default: 0 })
  attempts: number;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('wallets')
export class Wallet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.wallet, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ default: 0 })
  balance: number;

  @Column({ default: 0 })
  availableBalance: number;

  @Column({ default: 'NGN' })
  currency: string;

  // Bank account used for withdrawals (provider-agnostic).
  @Column({ nullable: true })
  bankName: string;

  @Column({ nullable: true })
  bankCode: string;

  @Column({ nullable: true })
  accountNumber: string;

  @Column({ nullable: true })
  accountName: string;

  /** Legacy Paystack transfer recipient code. */
  @Column({ nullable: true })
  recipientCode: string;

  /** Provider where the payout account lives (e.g. cloove). */
  @Column({ nullable: true })
  payoutProvider: string;

  /** Payout account ID at the provider (Cloove payout account id). */
  @Column({ nullable: true })
  payoutAccountId: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
