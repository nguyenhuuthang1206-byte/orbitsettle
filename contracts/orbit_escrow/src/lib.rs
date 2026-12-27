//! OrbitSettle Soroban Multi-Milestone Escrow Contract (SCF Tranche 1 Reference).
//!
//! Supports Stellar Asset Contract (SAC) tokens (including issued USDC and native XLM),
//! deterministic SHA-256 payout manifest anchoring (`manifest_hash`), time-locked recipient
//! claims (`unlock_ts`), and protocol-enforced sponsor auto-reclaim (`expiry_ts`).

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum EscrowError {
    InvalidAmount = 1,
    InvalidWindow = 2,
    NotFound = 3,
    AlreadySettled = 4,
    TooEarlyToClaim = 5,
    ClaimWindowExpired = 6,
    TooEarlyToReclaim = 7,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    Locked = 0,
    Claimed = 1,
    Reclaimed = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneEscrow {
    pub sponsor: Address,
    pub recipient: Address,
    pub token: Address,
    pub amount: i128,
    pub unlock_ts: u64,
    pub expiry_ts: u64,
    pub manifest_hash: BytesN<32>,
    pub status: EscrowStatus,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    NextId,
    Escrow(u64),
}

#[contract]
pub struct OrbitEscrowContract;

#[contractimpl]
impl OrbitEscrowContract {
    /// Locks `amount` of SAC `token` from `sponsor` for `recipient` with time bounds
    /// `[unlock_ts, expiry_ts)` and a 32-byte SHA-256 `manifest_hash`.
    pub fn create_escrow(
        env: Env,
        sponsor: Address,
        recipient: Address,
        token_addr: Address,
        amount: i128,
        unlock_ts: u64,
        expiry_ts: u64,
        manifest_hash: BytesN<32>,
    ) -> Result<u64, EscrowError> {
        sponsor.require_auth();
        if amount <= 0 {
            return Err(EscrowError::InvalidAmount);
        }
        if expiry_ts <= unlock_ts || expiry_ts <= env.ledger().timestamp() {
            return Err(EscrowError::InvalidWindow);
        }

        let id: u64 = env.storage().persistent().get(&DataKey::NextId).unwrap_or(1);
        env.storage().persistent().set(&DataKey::NextId, &(id + 1));

        let record = MilestoneEscrow {
            sponsor: sponsor.clone(),
            recipient,
            token: token_addr.clone(),
            amount,
            unlock_ts,
            expiry_ts,
            manifest_hash,
            status: EscrowStatus::Locked,
        };
        env.storage().persistent().set(&DataKey::Escrow(id), &record);

        let client = token::Client::new(&env, &token_addr);
        client.transfer(&sponsor, &env.current_contract_address(), &amount);
        Ok(id)
    }

    /// Recipient claims escrowed funds once `now >= unlock_ts` and `now < expiry_ts`.
    pub fn claim(env: Env, escrow_id: u64) -> Result<(), EscrowError> {
        let key = DataKey::Escrow(escrow_id);
        let mut record: MilestoneEscrow = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(EscrowError::NotFound)?;

        record.recipient.require_auth();
        if record.status != EscrowStatus::Locked {
            return Err(EscrowError::AlreadySettled);
        }
        let now = env.ledger().timestamp();
        if now < record.unlock_ts {
            return Err(EscrowError::TooEarlyToClaim);
        }
        if now >= record.expiry_ts {
            return Err(EscrowError::ClaimWindowExpired);
        }

        // Checks-effects-interactions: mark settled before external token transfer
        record.status = EscrowStatus::Claimed;
        env.storage().persistent().set(&key, &record);

        let client = token::Client::new(&env, &record.token);
        client.transfer(&env.current_contract_address(), &record.recipient, &record.amount);
        Ok(())
    }

    /// Sponsor reclaims unclaimed funds strictly after `now >= expiry_ts`.
    pub fn reclaim(env: Env, escrow_id: u64) -> Result<(), EscrowError> {
        let key = DataKey::Escrow(escrow_id);
        let mut record: MilestoneEscrow = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(EscrowError::NotFound)?;

        record.sponsor.require_auth();
        if record.status != EscrowStatus::Locked {
            return Err(EscrowError::AlreadySettled);
        }
        if env.ledger().timestamp() < record.expiry_ts {
            return Err(EscrowError::TooEarlyToReclaim);
        }

        record.status = EscrowStatus::Reclaimed;
        env.storage().persistent().set(&key, &record);

        let client = token::Client::new(&env, &record.token);
        client.transfer(&env.current_contract_address(), &record.sponsor, &record.amount);
        Ok(())
    }

    /// Read-only view for 30-second public audit without wallet connection.
    pub fn get_escrow(env: Env, escrow_id: u64) -> Result<MilestoneEscrow, EscrowError> {
        env.storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(EscrowError::NotFound)
    }
}
