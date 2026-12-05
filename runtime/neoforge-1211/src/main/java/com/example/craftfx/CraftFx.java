package com.example.craftfx;

import com.example.craftfx.client.CraftFxClient;
import com.example.craftfx.command.CraftFxCommands;
import com.example.craftfx.entity.AuraEntity;
import com.mojang.logging.LogUtils;
import net.minecraft.core.registries.Registries;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.MobCategory;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.registries.DeferredHolder;
import net.neoforged.neoforge.registries.DeferredRegister;
import org.slf4j.Logger;

@Mod(CraftFx.MODID)
public final class CraftFx {
    public static final String MODID = "craftfx";
    public static final Logger LOGGER = LogUtils.getLogger();

    public static final DeferredRegister<EntityType<?>> ENTITY_TYPES =
            DeferredRegister.create(Registries.ENTITY_TYPE, MODID);

    public static final DeferredHolder<EntityType<?>, EntityType<AuraEntity>> AURA =
            ENTITY_TYPES.register("aura", () -> EntityType.Builder
                    .of(AuraEntity::new, MobCategory.MISC)
                    .sized(0.5F, 0.5F)
                    .clientTrackingRange(10)
                    .updateInterval(3)
                    .build("aura"));

    public CraftFx(IEventBus modEventBus) {
        ENTITY_TYPES.register(modEventBus);
        NeoForge.EVENT_BUS.register(CraftFxCommands.class);
        if (FMLEnvironment.dist == Dist.CLIENT) {
            CraftFxClient.init(modEventBus);
        }
    }
}
