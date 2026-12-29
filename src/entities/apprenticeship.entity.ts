import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ApprenticeshipRequestStatus, ApprenticeshipStatus } from './enums';
import { User } from './user.entity';

@Entity('apprentice_payment_plans')
export class ApprenticePaymentPlan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  artisanId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'artisanId' })
  artisan: User;

  @Column()
  totalAmount: number;

  @Column({ default: 'NGN' })
  currency: string;

  @Column({ default: 1 })
  installments: number;

  @Column({ default: 'monthly' })
  schedule: string;

  @Column({ type: 'text', nullable: true })
  note: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('apprenticeship_requests')
export class ApprenticeshipRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  apprenticeId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'apprenticeId' })
  apprentice: User;

  @Column()
  artisanId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'artisanId' })
  artisan: User;

  @Column()
  requestedPeriodMonths: number;

  @Column({ type: 'text', nullable: true })
  message: string;

  @Column({ type: 'enum', enum: ApprenticeshipRequestStatus, default: ApprenticeshipRequestStatus.PENDING })
  status: ApprenticeshipRequestStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('apprenticeships')
export class Apprenticeship {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  requestId: string;

  @ManyToOne(() => ApprenticeshipRequest, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'requestId' })
  request: ApprenticeshipRequest;

  @Column()
  artisanId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'artisanId' })
  artisan: User;

  @Column()
  apprenticeId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'apprenticeId' })
  apprentice: User;

  @Column()
  periodMonths: number;

  @Column({ type: 'timestamptz' })
  startDate: Date;

  @Column({ type: 'timestamptz' })
  endDate: Date;

  @Column({ type: 'enum', enum: ApprenticeshipStatus, default: ApprenticeshipStatus.ACTIVE })
  status: ApprenticeshipStatus;

  @Column({ nullable: true })
  paymentPlanId: string;

  @ManyToOne(() => ApprenticePaymentPlan, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'paymentPlanId' })
  paymentPlan: ApprenticePaymentPlan;

  @Column({ type: 'text', nullable: true })
  note: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('apprenticeship_progress')
export class ApprenticeshipProgress {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  apprenticeshipId: string;

  @ManyToOne(() => Apprenticeship, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'apprenticeshipId' })
  apprenticeship: Apprenticeship;

  @Column()
  authorId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'authorId' })
  author: User;

  @Column({ type: 'text' })
  note: string;

  @Column({ nullable: true })
  milestone: string;

  @CreateDateColumn()
  createdAt: Date;
}
